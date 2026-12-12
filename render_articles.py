#!/usr/bin/env python3
"""Render the مقالات section from the panel's article rows.

The rows live in the Supabase table a11_articles and are edited from
/admin.html. This script is run by GitHub Actions after every save (and on a
schedule), and writes:

  articles/<slug>.html   one page per published row
  articles/index.html    the listing, built from the same rows
  sitemap.xml            article URLs replaced, every other URL kept

A row that is not published has no page: if it had one, the page is removed,
together with its card and its sitemap line, in the same commit.

Usage: python3 render_articles.py [--check]
"""
import datetime
import html
import json
import os
import re
import sys
import urllib.error
import urllib.request

BRAND = 'أضواء السويس'
TAGLINE = 'كهربائي وتأسيس وصيانة في السويس'
SITE = 'https://mohamedsabryhassan12-blip.github.io/adwaa-elsuez'
ROOT = os.path.dirname(os.path.abspath(__file__))
ART_DIR = os.path.join(ROOT, 'articles')


# ---------- page pieces, same as the site's original generator ----------

def esc(t):
    return html.escape(t or '', quote=True)


def inline(t):
    t = esc(t)
    t = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<a href="\2">\1</a>', t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    return t


def blocks(md):
    """Small markdown subset: ##/### headings, - lists, > quotes, images, paragraphs."""
    out, buf, mode = [], [], None

    def flush_para():
        if buf:
            out.append('<p>%s</p>' % inline(' '.join(buf)))
            del buf[:]

    def close_list():
        nonlocal mode
        if mode == 'ul':
            out.append('</ul>')
        mode = None

    for raw in (md or '').split('\n'):
        line = raw.rstrip()
        if not line.strip():
            flush_para()
            close_list()
            continue
        m = re.match(r'^(#{2,3})\s+(.*)$', line)
        if m:
            flush_para()
            close_list()
            level = len(m.group(1))
            out.append('<h%d>%s</h%d>' % (level, inline(m.group(2)), level))
            continue
        if line.startswith('> '):
            flush_para()
            close_list()
            out.append('<blockquote><p>%s</p></blockquote>' % inline(line[2:]))
            continue
        if line.startswith('- '):
            flush_para()
            if mode != 'ul':
                out.append('<ul>')
                mode = 'ul'
            out.append('<li>%s</li>' % inline(line[2:]))
            continue
        m = re.match(r'^!\[([^\]]*)\]\(([^)]+)\)$', line.strip())
        if m:
            flush_para()
            close_list()
            out.append('<figure><img src="%s" alt="%s" loading="lazy"><figcaption>%s</figcaption></figure>'
                       % (esc(m.group(2)), esc(m.group(1)), esc(m.group(1))))
            continue
        close_list()
        buf.append(line.strip())
    flush_para()
    close_list()
    return '\n'.join(out)


NAV = [('index.html', 'الرئيسية', 'home'), ('taasis.html', 'تأسيس', 'taasis'),
       ('siyana.html', 'صيانة وأعطال', 'siyana'), ('idaa.html', 'إضاءة', 'idaa'),
       ('aamal.html', 'أعمالنا', 'aamal'), ('articles/index.html', 'مقالات', 'articles'),
       ('areas/index.html', 'المناطق', 'areas'),
       ('contact.html#request', 'اطلب زيارة', 'request'),
       ('contact.html', 'تواصل', 'contact')]


def header(prefix, active):
    links = '\n'.join('                <a href="%s%s"%s>%s</a>' % (
        prefix, href, ' aria-current="page"' if key == active else '', label)
        for href, label, key in NAV)
    return '''<header class="site-header">
        <div class="wrap">
            <a class="brand" href="%sindex.html">
                <span class="brand-name">%s</span>
                <span class="brand-line">%s</span>
            </a>
            <nav class="nav">
%s
            </nav>
            <a class="header-cta" href="%scontact.html">تواصل</a>
            <button class="nav-toggle" type="button" aria-label="القائمة">القائمة</button>
        </div>
    </header>''' % (prefix, BRAND, TAGLINE, links, prefix)


def footer(prefix):
    links = '\n'.join('                <a href="%s%s">%s</a>' % (prefix, href, label) for href, label, _ in NAV)
    return '''<footer class="site-footer">
        <div class="wrap">
            <div>
                <div class="footer-brand">%s</div>
                <div class="footer-line">%s</div>
            </div>
            <nav class="footer-nav">
%s
            </nav>
            <div class="footer-meta">© <span id="year">2026</span> %s<span data-districts-section> · بنشتغل في <span data-districts-line></span></span></div>
        </div>
    </footer>
    <script>document.getElementById('year').textContent = new Date().getFullYear();</script>''' % (BRAND, TAGLINE, links, BRAND)


def page_shell(title, description, canonical, body, prefix, active, extra_head=''):
    return '''<!doctype html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>%s</title>
    <meta name="description" content="%s">
    <meta name="robots" content="noindex, nofollow">
    <link rel="canonical" href="%s">
    <meta property="og:title" content="%s">
    <meta property="og:description" content="%s">
    <meta property="og:type" content="article">
    <meta property="og:locale" content="ar_EG">
    <meta property="og:url" content="%s">
    <meta name="theme-color" content="#0e1b2c">
    <link rel="stylesheet" href="%sstyle.css">
%s</head>
<body data-page="%s">
    %s
    <main>
%s
    </main>
    %s
    <script src="%sconfig.js"></script>
    <script src="%sdefaults.js"></script>
    <script src="%ssite.js"></script>
</body>
</html>
''' % (esc(title), esc(description), esc(canonical), esc(title), esc(description),
       esc(canonical), prefix, extra_head, active, header(prefix, active), body, footer(prefix),
       prefix, prefix, prefix)


def iso_date(value):
    if not value:
        return ''
    for fmt in ('%Y-%m-%d', '%Y-%m-%dT%H:%M:%S'):
        try:
            return datetime.datetime.strptime(value[:19], fmt).isoformat()
        except ValueError:
            continue
    return value


def arabic_date(value):
    if not value:
        return ''
    try:
        d = datetime.datetime.strptime(value[:10], '%Y-%m-%d')
    except ValueError:
        return value
    months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو',
              'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
    return '%d %s %d' % (d.day, months[d.month - 1], d.year)


# ---------- data ----------

def config():
    with open(os.path.join(ROOT, 'config.js'), encoding='utf-8') as fh:
        raw = fh.read()
    url = re.search(r"supabaseUrl:\s*'([^']+)'", raw)
    key = re.search(r"supabaseAnonKey:\s*'([^']+)'", raw)
    if not url or not key:
        raise SystemExit('config.js has no supabase url/key')
    return url.group(1).rstrip('/'), key.group(1)


def fetch_published():
    url, key = config()
    endpoint = (url + '/rest/v1/a11_articles?select=slug,title,seo_title,description,excerpt,'
                'cover_url,cover_alt,cover_credit,body,status,published_at,sort_order'
                '&status=eq.published&order=sort_order.asc,published_at.desc')
    req = urllib.request.Request(endpoint, headers={
        'apikey': key, 'Authorization': 'Bearer ' + key, 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            if res.status != 200:
                raise SystemExit('read articles failed: HTTP %s' % res.status)
            rows = json.loads(res.read().decode('utf-8'))
    except urllib.error.URLError as error:
        raise SystemExit('read articles failed: %s' % error)
    if not isinstance(rows, list):
        raise SystemExit('read articles failed: unexpected body')
    return rows


# ---------- render ----------

def article_page(a):
    slug = a['slug']
    cover_html = ''
    if a.get('cover_url'):
        cover_html = ('<figure class="article-cover"><img src="%s" alt="%s" fetchpriority="high">'
                      '<figcaption>%s</figcaption></figure>'
                      % (esc(a['cover_url']), esc(a.get('cover_alt') or a['title']),
                         esc(a.get('cover_credit') or '')))
    ld = {
        '@context': 'https://schema.org', '@type': 'BlogPosting',
        'headline': a['title'], 'description': a.get('description') or a.get('excerpt') or '',
        'inLanguage': 'ar',
        'datePublished': iso_date(a.get('published_at')),
        'dateModified': iso_date(a.get('published_at')),
        'author': {'@type': 'Organization', 'name': BRAND},
        'publisher': {'@type': 'Organization', 'name': BRAND},
        'mainEntityOfPage': {'@type': 'WebPage', '@id': '%s/articles/%s.html' % (SITE, slug)},
    }
    if a.get('cover_url'):
        ld['image'] = [a['cover_url']]
    extra = '    <script type="application/ld+json">%s</script>\n' % json.dumps(ld, ensure_ascii=False)

    body = '''        <section class="page-head article-head">
            <div class="wrap">
                <div class="crumbs"><a href="../index.html">الرئيسية</a> · <a href="index.html">مقالات</a></div>
                <h1>%s</h1>
                <p class="article-meta">%s</p>
            </div>
        </section>

        <article class="article-body">
            <div class="wrap article-wrap">
%s
%s
                <div class="article-cta">
                    <h2>عندك شغل كهرباء في السويس؟</h2>
                    <p>ابعت صورة أو وصف الشغل، وإحنا نقولك الخطوة الجاية.</p>
                    <a class="btn btn-primary" href="../contact.html">تواصل معنا</a>
                </div>
            </div>
        </article>
''' % (esc(a['title']), esc(arabic_date(a.get('published_at'))), cover_html, blocks(a.get('body')))

    return page_shell(a['title'] + ' | ' + BRAND,
                      a.get('description') or a.get('excerpt') or '',
                      '%s/articles/%s.html' % (SITE, slug),
                      body, '../', 'articles', extra)


def index_page(rows):
    cards = []
    for a in rows:
        img = ('<img src="%s" alt="%s" loading="lazy">'
               % (esc(a['cover_url']), esc(a.get('cover_alt') or a['title']))) if a.get('cover_url') else ''
        cards.append('''                <a class="article-card" href="%s.html">
                    %s
                    <div class="article-card-body">
                        <h2>%s</h2>
                        <p>%s</p>
                        <span class="article-date">%s</span>
                    </div>
                </a>''' % (esc(a['slug']), img, esc(a['title']), esc(a.get('excerpt') or ''),
                           esc(arabic_date(a.get('published_at')))))

    index_body = '''        <section class="page-head">
            <div class="wrap">
                <div class="crumbs"><a href="../index.html">الرئيسية</a> · مقالات</div>
                <h1>مقالات عن الكهرباء في البيت</h1>
                <p>حاجات بنشرحها ببساطة لصاحب الشقة في السويس: التأسيس، الأعطال، والإضاءة، وإمتى تنادي فني.</p>
            </div>
        </section>

        <section>
            <div class="wrap">
                <div class="article-grid">
%s
                </div>
            </div>
        </section>
''' % ('\n'.join(cards) if cards else '                <p>لسه مفيش مقالات منشورة.</p>')

    return page_shell('مقالات | ' + BRAND,
                      'مقالات عن تأسيس الكهرباء والصيانة والإضاءة في السويس، بلغة بسيطة لصاحب الشقة.',
                      '%s/articles/index.html' % SITE,
                      index_body, '../', 'articles')


def sitemap_with(rows):
    path = os.path.join(ROOT, 'sitemap.xml')
    with open(path, encoding='utf-8') as fh:
        current = fh.read()
    keep = [line for line in current.splitlines()
            if '/articles/' not in line or '/articles/index.html' in line]
    article_lines = ['    <url><loc>%s/articles/%s.html</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>'
                     % (SITE, a['slug']) for a in rows]
    out = []
    inserted = False
    for line in keep:
        out.append(line)
        if '/articles/index.html' in line:
            out.extend(article_lines)
            inserted = True
    if not inserted:
        raise SystemExit('sitemap has no articles/index.html line to anchor on')
    return '\n'.join(out) + '\n'


def main():
    check_only = '--check' in sys.argv
    rows = fetch_published()
    if not rows and os.path.isdir(ART_DIR):
        existing = [f for f in os.listdir(ART_DIR) if f.endswith('.html') and f != 'index.html']
        if existing:
            raise SystemExit('no published articles came back, but %d pages exist: refusing to delete. '
                             'Re-run with the rows present, or delete them by hand.' % len(existing))

    os.makedirs(ART_DIR, exist_ok=True)
    wanted = {}
    for a in rows:
        wanted[a['slug'] + '.html'] = article_page(a)
    wanted['index.html'] = index_page(rows)

    changes = []
    for name, content in wanted.items():
        path = os.path.join(ART_DIR, name)
        old = None
        if os.path.exists(path):
            with open(path, encoding='utf-8') as fh:
                old = fh.read()
        if old != content:
            changes.append(('write', 'articles/' + name))
            if not check_only:
                with open(path, 'w', encoding='utf-8') as fh:
                    fh.write(content)

    for name in sorted(os.listdir(ART_DIR)):
        if not name.endswith('.html'):
            continue
        if name not in wanted:
            changes.append(('delete', 'articles/' + name))
            if not check_only:
                os.remove(os.path.join(ART_DIR, name))

    new_sitemap = sitemap_with(rows)
    with open(os.path.join(ROOT, 'sitemap.xml'), encoding='utf-8') as fh:
        if fh.read() != new_sitemap:
            changes.append(('write', 'sitemap.xml'))
            if not check_only:
                with open(os.path.join(ROOT, 'sitemap.xml'), 'w', encoding='utf-8') as fh:
                    fh.write(new_sitemap)

    for action, path in changes:
        print('%s %s' % (action, path))
    print('%d published article(s), %d change(s)%s'
          % (len(rows), len(changes), ' (check only)' if check_only else ''))


if __name__ == '__main__':
    main()
