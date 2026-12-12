(function () {
    'use strict';

    var CONFIG = window.ADWAA_CONFIG || {};
    var DEFAULTS = window.ADWAA_DEFAULTS || {};
    var TABLE = CONFIG.table || 'a11_site_content';
    var BUCKET = CONFIG.bucket || 'a11-work-photos';
    var STORE = 'a11_session_v1';
    var state = { session: null, email: '' };

    function $(id) { return document.getElementById(id); }
    function text(v) { return (v === null || v === undefined) ? '' : String(v).trim(); }

    function digits(value) {
        return String(value || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
    }
    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    function api(path) { return String(CONFIG.supabaseUrl || '').replace(/\/$/, '') + path; }

    function say(el, message, kind) {
        el.textContent = message;
        el.className = 'status show ' + (kind || 'ok');
    }

    function hide(el) { el.style.display = 'none'; }
    function show(el) { el.style.display = ''; }

    /* ---------- session ---------- */

    function saveSession(data) {
        var session = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Date.now() + ((data.expires_in || 3600) * 1000) - 60000,
            email: (data.user && data.user.email) || state.email
        };
        state.session = session;
        try { localStorage.setItem(STORE, JSON.stringify(session)); } catch (e) {}
        return session;
    }

    function readStored() {
        try {
            var raw = localStorage.getItem(STORE);
            if (!raw) return null;
            var parsed = JSON.parse(raw);
            if (!parsed || !parsed.access_token) return null;
            return parsed;
        } catch (e) { return null; }
    }

    function clearSession() {
        state.session = null;
        try { localStorage.removeItem(STORE); } catch (e) {}
    }

    function refreshSession(session) {
        return fetch(api('/auth/v1/token?grant_type=refresh_token'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey },
            body: JSON.stringify({ refresh_token: session.refresh_token })
        }).then(function (res) {
            if (!res.ok) throw new Error('refresh ' + res.status);
            return res.json();
        }).then(function (data) { return saveSession(data); });
    }

    function validSession() {
        var session = state.session;
        if (!session) return Promise.reject(new Error('no session'));
        if (session.expires_at && Date.now() < session.expires_at) return Promise.resolve(session);
        return refreshSession(session);
    }

    /* ---------- auth without a library ---------- */

    function panelUrl() {
        return location.origin + location.pathname;
    }

    function sendLink(email) {
        var url = api('/auth/v1/otp?redirect_to=' + encodeURIComponent(panelUrl()));
        return fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: CONFIG.supabaseAnonKey },
            body: JSON.stringify({ email: email, create_user: true })
        }).then(function (res) {
            return res.text().then(function (body) {
                if (!res.ok) throw new Error('otp ' + res.status + ' ' + body.slice(0, 200));
                return true;
            });
        });
    }

    // The default Supabase email sends a link back to the panel with the session in the
    // URL fragment, so the panel reads it from there instead of asking for a code.
    function sessionFromHash() {
        var raw = String(location.hash || '').replace(/^#/, '');
        if (!raw) return null;
        var params = {};
        raw.split('&').forEach(function (pair) {
            var bits = pair.split('=');
            if (bits[0]) params[decodeURIComponent(bits[0])] = decodeURIComponent(bits[1] || '');
        });
        if (params.error || params.error_description) {
            return { error: params.error_description || params.error };
        }
        if (!params.access_token) return null;
        return saveSession({
            access_token: params.access_token,
            refresh_token: params.refresh_token,
            expires_in: parseInt(params.expires_in || '3600', 10),
            user: null
        });
    }

    /* ---------- data ---------- */

    function authHeaders(session, extra) {
        var headers = {
            apikey: CONFIG.supabaseAnonKey,
            Authorization: 'Bearer ' + (session ? session.access_token : CONFIG.supabaseAnonKey)
        };
        Object.keys(extra || {}).forEach(function (k) { headers[k] = extra[k]; });
        return headers;
    }

    function readContent(session) {
        return fetch(api('/rest/v1/' + TABLE + '?id=eq.1&select=content'), {
            headers: authHeaders(session)
        }).then(function (res) {
            if (!res.ok) throw new Error('read ' + res.status);
            return res.json();
        }).then(function (rows) {
            return (Array.isArray(rows) && rows.length) ? (rows[0].content || null) : null;
        });
    }

    function writeContent(session, content) {
        return fetch(api('/rest/v1/' + TABLE + '?on_conflict=id'), {
            method: 'POST',
            headers: authHeaders(session, {
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates,return=minimal'
            }),
            body: JSON.stringify([{ id: 1, content: content, updated_at: new Date().toISOString() }])
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (body) {
                    throw new Error('write ' + res.status + ' ' + body.slice(0, 200));
                });
            }
            return true;
        });
    }

    function uploadPhoto(session, file) {
        var name = Date.now() + '-' + file.name.replace(/[^\w.\-]+/g, '-');
        return fetch(api('/storage/v1/object/' + BUCKET + '/' + name), {
            method: 'POST',
            headers: authHeaders(session, {
                'Content-Type': file.type || 'application/octet-stream',
                'x-upsert': 'false',
                'cache-control': '31536000'
            }),
            body: file
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (body) {
                    throw new Error('upload ' + res.status + ' ' + body.slice(0, 200));
                });
            }
            return api('/storage/v1/object/public/' + BUCKET + '/' + name);
        });
    }

    /* ---------- repeatable blocks ---------- */

    function serviceRow(service, index) {
        var wrap = document.createElement('div');
        wrap.className = 'repeat-item';
        wrap.innerHTML =
            '<div class="repeat-head"><span>خدمة ' + (index + 1) + '</span>' +
            '<button type="button" class="btn-line" data-remove>حذف</button></div>' +
            '<label>اسم الخدمة<input data-k="title" type="text"></label>' +
            '<label>السطر اللي تحتها<textarea data-k="line"></textarea></label>' +
            '<label>الصفحة اللي بتفتحها<input data-k="href" type="text" dir="ltr"></label>';
        wrap.querySelector('[data-k="title"]').value = text(service.title);
        wrap.querySelector('[data-k="line"]').value = text(service.line);
        wrap.querySelector('[data-k="href"]').value = text(service.href);
        wrap.querySelector('[data-remove]').addEventListener('click', function () { wrap.remove(); });
        return wrap;
    }

    function priceRow(price) {
        var wrap = document.createElement('div');
        wrap.className = 'repeat-item';
        wrap.innerHTML =
            '<div class="repeat-head"><span>سطر سعر</span>' +
            '<button type="button" class="btn-line" data-remove>حذف</button></div>' +
            '<div class="row-2"><label>الوصف<input data-k="label" type="text"></label>' +
            '<label>القيمة<input data-k="value" type="text"></label></div>';
        wrap.querySelector('[data-k="label"]').value = text(price.label);
        wrap.querySelector('[data-k="value"]').value = text(price.value);
        wrap.querySelector('[data-remove]').addEventListener('click', function () { wrap.remove(); });
        return wrap;
    }

    function phoneRow(phone, index) {
        var wrap = document.createElement('div');
        wrap.className = 'repeat-item';
        wrap.innerHTML =
            '<div class="repeat-head"><span class="phone-pos"></span>' +
            '<span style="display:flex;gap:8px">' +
            '<button type="button" class="btn-line" data-top>خليه الأساسي</button>' +
            '<button type="button" class="btn-line" data-remove>حذف</button></span></div>' +
            '<div class="row-2"><label>الرقم<input data-k="number" type="tel" dir="ltr" placeholder="201000000000"></label>' +
            '<label>اسم اختياري<input data-k="label" type="text" placeholder="واتساب أساسي، للمكالمات"></label></div>';
        wrap.querySelector('[data-k="number"]').value = text(phone.number);
        wrap.querySelector('[data-k="label"]').value = text(phone.label);
        wrap.querySelector('.phone-pos').textContent = index === 0 ? 'الأساسي' : 'رقم ' + (index + 1);
        wrap.querySelector('[data-remove]').addEventListener('click', function () {
            wrap.remove();
            refreshPhonePositions();
        });
        wrap.querySelector('[data-top]').addEventListener('click', function () {
            var list = $('phones');
            list.insertBefore(wrap, list.firstChild);
            refreshPhonePositions();
        });
        return wrap;
    }

    function refreshPhonePositions() {
        var rows = document.querySelectorAll('#phones .repeat-item');
        rows.forEach(function (row, index) {
            var tag = row.querySelector('.phone-pos');
            if (tag) tag.textContent = index === 0 ? 'الأساسي' : 'رقم ' + (index + 1);
        });
    }

    function photoRow(photo) {
        var wrap = document.createElement('div');
        wrap.className = 'repeat-item';
        wrap.innerHTML =
            '<div class="admin-photo"><img alt=""><div>' +
            '<div class="repeat-head"><span>صورة</span>' +
            '<button type="button" class="btn-line" data-remove>حذف</button></div>' +
            '<div class="row-2"><label>الحي<input data-k="district" type="text"></label>' +
            '<label>نوع الشغل<input data-k="kind" type="text"></label></div>' +
            '</div></div>';
        wrap.querySelector('img').src = text(photo.url);
        wrap.querySelector('[data-k="district"]').value = text(photo.district);
        wrap.querySelector('[data-k="kind"]').value = text(photo.kind);
        wrap.dataset.url = text(photo.url);
        wrap.querySelector('[data-remove]').addEventListener('click', function () { wrap.remove(); });
        return wrap;
    }

    /* ---------- form ---------- */

    function fillForm(content) {
        $('brand').value = text(content.brand) || DEFAULTS.brand;
        $('tagline').value = text(content.tagline) || DEFAULTS.tagline;
        $('city').value = text(content.city) || DEFAULTS.city;
        var phones = Array.isArray(content.phones) ? content.phones.filter(function (p) { return p && text(p.number); }) : [];
        if (!phones.length && text(content.whatsapp)) phones = [{ number: content.whatsapp, label: '' }];
        var phoneBox = $('phones');
        phoneBox.innerHTML = '';
        phones.forEach(function (p, i) { phoneBox.appendChild(phoneRow(p, i)); });
        $('warranty').value = text(content.warranty);
        $('hours').value = text(content.hours);
        $('night').value = text(content.night_calls);
        $('districts').value = (Array.isArray(content.districts) ? content.districts : []).join('، ');

        var services = $('services');
        services.innerHTML = '';
        (Array.isArray(content.services) ? content.services : []).forEach(function (s, i) {
            services.appendChild(serviceRow(s, i));
        });

        var prices = $('prices');
        prices.innerHTML = '';
        (Array.isArray(content.prices) ? content.prices : []).forEach(function (p) {
            prices.appendChild(priceRow(p));
        });

        var photos = $('photos');
        photos.innerHTML = '';
        (Array.isArray(content.photos) ? content.photos : []).forEach(function (p) {
            photos.appendChild(photoRow(p));
        });
    }

    function collectPhones() {
        var out = [];
        document.querySelectorAll('#phones .repeat-item').forEach(function (row) {
            var number = digits(row.querySelector('[data-k="number"]').value);
            if (!number) return;
            out.push({ number: number, label: text(row.querySelector('[data-k="label"]').value) });
        });
        return out;
    }

    function firstPhoneNumber() {
        var list = collectPhones();
        return list.length ? list[0].number : '';
    }

    function collect() {
        var services = [];
        document.querySelectorAll('#services .repeat-item').forEach(function (row) {
            var title = text(row.querySelector('[data-k="title"]').value);
            if (!title) return;
            services.push({
                key: title,
                title: title,
                line: text(row.querySelector('[data-k="line"]').value),
                href: text(row.querySelector('[data-k="href"]').value)
            });
        });

        var prices = [];
        document.querySelectorAll('#prices .repeat-item').forEach(function (row) {
            var label = text(row.querySelector('[data-k="label"]').value);
            if (!label) return;
            prices.push({ label: label, value: text(row.querySelector('[data-k="value"]').value) });
        });

        var photos = [];
        document.querySelectorAll('#photos .repeat-item').forEach(function (row) {
            if (!row.dataset.url) return;
            photos.push({
                url: row.dataset.url,
                district: text(row.querySelector('[data-k="district"]').value),
                kind: text(row.querySelector('[data-k="kind"]').value)
            });
        });

        return {
            brand: text($('brand').value) || DEFAULTS.brand,
            tagline: text($('tagline').value) || DEFAULTS.tagline,
            city: text($('city').value) || DEFAULTS.city,
            whatsapp: firstPhoneNumber(),
            phones: collectPhones(),
            warranty: text($('warranty').value),
            hours: text($('hours').value),
            night_calls: text($('night').value),
            districts: text($('districts').value).split(/[،,\n]/).map(function (d) { return d.trim(); }).filter(Boolean),
            services: services,
            prices: prices,
            photos: photos
        };
    }

    function merged(saved) {
        var out = clone(DEFAULTS);
        Object.keys(saved || {}).forEach(function (k) {
            if (saved[k] !== null && saved[k] !== undefined) out[k] = saved[k];
        });
        return out;
    }


    /* ---------- visit requests ---------- */

    var REQUESTS = CONFIG.requestsTable || 'a11_requests';

    function loadRequests(session) {
        var list = $('requests-list');
        var status = $('requests-status');
        if (!list) return;
        list.innerHTML = '';
        say(status, 'بنجيب الطلبات...', 'ok');
        return fetch(api('/rest/v1/' + REQUESTS + '?select=*&order=created_at.desc&limit=100'), {
            headers: authHeaders(session)
        }).then(function (res) {
            if (!res.ok) throw new Error('read ' + res.status);
            return res.json();
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) {
                say(status, 'مفيش طلبات لسه.', 'ok');
                return;
            }
            say(status, rows.length + ' طلب.', 'ok');
            rows.forEach(function (row) { list.appendChild(requestCard(session, row)); });
        }).catch(function (error) {
            say(status, 'مش قادر أجيب الطلبات: ' + error.message, 'err');
        });
    }

    function requestCard(session, row) {
        var wrap = document.createElement('div');
        wrap.className = 'request-item';

        var head = document.createElement('div');
        head.className = 'request-head';
        var title = document.createElement('b');
        title.textContent = text(row.name) || 'من غير اسم';
        var when = document.createElement('span');
        when.className = 'request-when';
        when.textContent = formatWhen(row.created_at);
        head.appendChild(title);
        head.appendChild(when);
        wrap.appendChild(head);

        var rows = [
            ['الموبايل', text(row.phone)],
            ['الخدمة', text(row.service)],
            ['المنطقة', text(row.district)],
            ['الشارع', text(row.area)],
            ['الوصف', text(row.details)],
            ['الصفحة', text(row.source_page)]
        ];
        rows.forEach(function (pair) {
            if (!pair[1]) return;
            var line = document.createElement('div');
            line.className = 'request-line';
            var k = document.createElement('span');
            k.textContent = pair[0] + ': ';
            var v = document.createElement('span');
            if (pair[0] === 'الموبايل') {
                var a = document.createElement('a');
                a.href = 'tel:' + digits(pair[1]);
                a.textContent = pair[1];
                v.appendChild(a);
            } else {
                v.textContent = pair[1];
            }
            line.appendChild(k);
            line.appendChild(v);
            wrap.appendChild(line);
        });

        if (row.lat && row.lng) {
            var map = document.createElement('div');
            map.className = 'request-line';
            var a2 = document.createElement('a');
            a2.href = 'https://maps.google.com/?q=' + row.lat + ',' + row.lng;
            a2.target = '_blank';
            a2.rel = 'noopener';
            a2.textContent = 'افتح الموقع على الخريطة';
            map.appendChild(a2);
            wrap.appendChild(map);
        }

        var foot = document.createElement('div');
        foot.className = 'request-foot';
        var select = document.createElement('select');
        [['new', 'جديد'], ['contacted', 'اتكلمنا'], ['done', 'خلص']].forEach(function (opt) {
            var o = document.createElement('option');
            o.value = opt[0];
            o.textContent = opt[1];
            if (text(row.status) === opt[0]) o.selected = true;
            select.appendChild(o);
        });
        var note = document.createElement('span');
        note.className = 'request-note';
        select.addEventListener('change', function () {
            select.disabled = true;
            setRequestStatus(session, row.id, select.value).then(function () {
                note.textContent = 'اتحدث';
                select.disabled = false;
            }).catch(function (error) {
                note.textContent = 'مش اتحفظ: ' + error.message;
                select.disabled = false;
            });
        });
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'btn-line';
        del.textContent = 'امسح الطلب';
        del.addEventListener('click', function () {
            if (!window.confirm('تمسح طلب ' + (text(row.name) || 'من غير اسم') + ' خالص؟')) return;
            del.disabled = true;
            note.textContent = 'بيمسح...';
            deleteRequest(session, row.id).then(function () {
                wrap.remove();
            }).catch(function (error) {
                note.textContent = 'مش اتمسح: ' + error.message;
                del.disabled = false;
            });
        });
        foot.appendChild(select);
        foot.appendChild(del);
        foot.appendChild(note);
        wrap.appendChild(foot);
        return wrap;
    }

    function setRequestStatus(session, id, status) {
        return fetch(api('/rest/v1/' + REQUESTS + '?id=eq.' + encodeURIComponent(id)), {
            method: 'PATCH',
            headers: authHeaders(session, {
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            }),
            body: JSON.stringify({ status: status })
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (body) {
                    throw new Error('update ' + res.status + ' ' + body.slice(0, 160));
                });
            }
            return res.json();
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) throw new Error('مفيش صف اتحدث');
            return true;
        });
    }

    function deleteRequest(session, id) {
        return fetch(api('/rest/v1/' + REQUESTS + '?id=eq.' + encodeURIComponent(id)), {
            method: 'DELETE',
            headers: authHeaders(session, {
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            })
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (body) {
                    throw new Error('delete ' + res.status + ' ' + body.slice(0, 160));
                });
            }
            return res.json();
        }).then(function (rows) {
            // a policy can answer 204 while deleting nothing, so demand the row back
            if (!Array.isArray(rows) || !rows.length) throw new Error('مفيش صف اتمسح');
            return true;
        });
    }

    function formatWhen(value) {
        if (!value) return '';
        var d = new Date(value);
        if (isNaN(d.getTime())) return text(value);
        try {
            return d.toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
        } catch (e) {
            return d.toISOString().slice(0, 16).replace('T', ' ');
        }
    }

    /* ---------- articles ---------- */

    var ARTICLES = CONFIG.articlesTable || 'a11_articles';

    function loadArticles(session) {
        var list = $('articles-list');
        if (!list) return Promise.resolve();
        list.innerHTML = '';
        say($('articles-status'), 'بنجيب المقالات...', 'ok');
        return fetch(api('/rest/v1/' + ARTICLES + '?select=slug,title,status,published_at,sort_order&order=sort_order.asc'), {
            headers: authHeaders(session)
        }).then(function (res) {
            if (!res.ok) throw new Error('read ' + res.status);
            return res.json();
        }).then(function (rows) {
            state.articles = rows || [];
            if (!state.articles.length) {
                say($('articles-status'), 'مفيش مقالات لسه.', 'ok');
                return;
            }
            say($('articles-status'), state.articles.length + ' مقال.', 'ok');
            state.articles.forEach(function (row) { list.appendChild(articleCard(session, row)); });
        }).catch(function (error) {
            say($('articles-status'), 'مش قادر أجيب المقالات: ' + error.message, 'err');
        });
    }

    function articleCard(session, row) {
        var wrap = document.createElement('div');
        wrap.className = 'request-item';
        var head = document.createElement('div');
        head.className = 'request-head';
        var title = document.createElement('b');
        title.textContent = text(row.title) || row.slug;
        var when = document.createElement('span');
        when.className = 'request-when';
        when.textContent = (row.status === 'published' ? 'منشور' : 'مسودة') +
            (row.published_at ? ' · ' + text(row.published_at) : '');
        head.appendChild(title);
        head.appendChild(when);
        wrap.appendChild(head);

        var line = document.createElement('div');
        line.className = 'request-line';
        line.textContent = 'articles/' + row.slug + '.html';
        wrap.appendChild(line);

        var foot = document.createElement('div');
        foot.className = 'request-foot';
        var open = document.createElement('button');
        open.type = 'button';
        open.className = 'btn-line';
        open.textContent = 'افتح للتعديل';
        open.addEventListener('click', function () { openArticle(session, row.slug); });
        foot.appendChild(open);
        wrap.appendChild(foot);
        return wrap;
    }

    function openArticle(session, slug) {
        show($('article-editor'));
        state.editingSlug = slug || null;
        $('article-editor-title').textContent = slug ? 'تعديل مقال' : 'مقال جديد';
        $('article-delete').style.display = slug ? '' : 'none';
        say($('article-status'), '', 'ok');
        if (!slug) {
            fillArticle({});
            return Promise.resolve();
        }
        return fetch(api('/rest/v1/' + ARTICLES + '?slug=eq.' + encodeURIComponent(slug) + '&select=*'), {
            headers: authHeaders(session)
        }).then(function (res) {
            if (!res.ok) throw new Error('read ' + res.status);
            return res.json();
        }).then(function (rows) {
            if (!rows.length) throw new Error('المقال مش موجود');
            fillArticle(rows[0]);
        }).catch(function (error) {
            say($('article-status'), 'مش قادر أفتح المقال: ' + error.message, 'err');
        });
    }

    function fillArticle(a) {
        $('a-title').value = text(a.title);
        $('a-desc').value = text(a.description);
        $('a-excerpt').value = text(a.excerpt);
        $('a-slug').value = text(a.slug);
        $('a-date').value = text(a.published_at).slice(0, 10);
        $('a-status').value = text(a.status) === 'published' ? 'published' : 'draft';
        $('a-cover').value = text(a.cover_url);
        $('a-cover-alt').value = text(a.cover_alt);
        $('a-keywords').value = text(a.keywords);
        $('a-body').value = text(a.body);
    }

    function collectArticle() {
        var title = text($('a-title').value);
        var slug = text($('a-slug').value).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
        if (!title) return { error: 'اكتب عنوان المقال.' };
        if (!slug) return { error: 'اكتب رابط المقال بحروف إنجليزي وأرقام وشرطات.' };
        var date = text($('a-date').value);
        return {
            row: {
                slug: slug,
                title: title,
                description: text($('a-desc').value),
                excerpt: text($('a-excerpt').value),
                keywords: text($('a-keywords').value),
                cover_url: text($('a-cover').value),
                cover_alt: text($('a-cover-alt').value),
                body: $('a-body').value,
                status: $('a-status').value === 'published' ? 'published' : 'draft',
                published_at: date || null,
                sort_order: nextSortOrder(slug),
                updated_at: new Date().toISOString()
            },
            slug: slug
        };
    }

    function nextSortOrder(slug) {
        var list = state.articles || [];
        var mine = list.filter(function (a) { return a.slug === slug; })[0];
        if (mine) return mine.sort_order;
        var max = 0;
        list.forEach(function (a) { if (a.sort_order > max) max = a.sort_order; });
        return max + 1;
    }

    function saveArticle(session) {
        var built = collectArticle();
        if (built.error) return Promise.reject(new Error(built.error));
        var row = built.row;
        var editing = state.editingSlug;
        var url = api('/rest/v1/' + ARTICLES + '?on_conflict=slug');
        var method = 'POST';
        var body = [row];
        if (editing) {
            method = 'PATCH';
            url = api('/rest/v1/' + ARTICLES + '?slug=eq.' + encodeURIComponent(editing));
            body = row;
        }
        return fetch(url, {
            method: method,
            headers: authHeaders(session, {
                'Content-Type': 'application/json',
                Prefer: 'resolution=merge-duplicates,return=representation'
            }),
            body: JSON.stringify(body)
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (t) {
                    throw new Error('save ' + res.status + ' ' + t.slice(0, 160));
                });
            }
            return res.json();
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) throw new Error('مفيش صف اتحفظ');
            state.editingSlug = row.slug;
            return row.slug;
        });
    }

    function deleteArticle(session, slug) {
        return fetch(api('/rest/v1/' + ARTICLES + '?slug=eq.' + encodeURIComponent(slug)), {
            method: 'DELETE',
            headers: authHeaders(session, {
                'Content-Type': 'application/json',
                Prefer: 'return=representation'
            })
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (t) {
                    throw new Error('delete ' + res.status + ' ' + t.slice(0, 160));
                });
            }
            return res.json();
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) throw new Error('مفيش صف اتمسح');
            return true;
        });
    }

    /* ---------- views ---------- */

    function showEditor(session) {
        state.session = session;
        hide($('auth-card'));
        show($('editor'));
        $('who').textContent = session.email || CONFIG.adminEmail || '';
        loadRequests(session);
        loadArticles(session);
        readContent(session).then(function (saved) {
            state.content = merged(saved || {});
            fillForm(state.content);
        }).catch(function (error) {
            say($('save-status'), 'مش قادر أقرا المحتوى: ' + error.message, 'err');
            fillForm(merged({}));
        });
    }

    function showAuth() {
        show($('auth-card'));
        hide($('editor'));
        $('email').value = CONFIG.adminEmail || '';
    }

    /* ---------- boot ---------- */

    function boot() {
        if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) {
            show($('not-configured'));
            hide($('auth-card'));
            hide($('editor'));
            return;
        }

        var returned = sessionFromHash();
        if (returned && returned.error) {
            showAuth();
            say($('auth-status'), 'اللينك مش مقبول: ' + returned.error, 'err');
            try { history.replaceState(null, '', panelUrl()); } catch (e) {}
            return;
        }
        if (returned) {
            try { history.replaceState(null, '', panelUrl()); } catch (e) {}
            location.replace(panelUrl());
            return;
        }

        var stored = readStored();
        if (stored) {
            state.email = stored.email || CONFIG.adminEmail;
            if (stored.expires_at && Date.now() >= stored.expires_at) {
                refreshSession(stored).then(showEditor).catch(function () { clearSession(); showAuth(); });
            } else {
                showEditor(stored);
            }
        } else {
            showAuth();
        }

        $('send-code').addEventListener('click', function () {
            var email = text($('email').value);
            if (!email) { say($('auth-status'), 'اكتب الإيميل الأول.', 'err'); return; }
            state.email = email;
            say($('auth-status'), 'بيبعت اللينك...', 'ok');
            sendLink(email).then(function () {
                say($('auth-status'), 'بعتنالك لينك على ' + email + '. افتحه من نفس المتصفح وهتدخل على طول.', 'ok');
            }).catch(function (error) {
                say($('auth-status'), 'مش اتبعت: ' + error.message, 'err');
            });
        });

        $('sign-out').addEventListener('click', function () {
            clearSession();
            showAuth();
            say($('auth-status'), 'خرجت.', 'ok');
        });

        $('save').addEventListener('click', function () {
            say($('save-status'), 'بيتحفظ...', 'ok');
            validSession().then(function (session) {
                return writeContent(session, collect());
            }).then(function () {
                say($('save-status'), 'اتحفظ. افتح الموقع في تاب تاني وهتلاقي التعديل.', 'ok');
            }).catch(function (error) {
                say($('save-status'), 'مش اتحفظ: ' + error.message, 'err');
            });
        });

        $('add-service').addEventListener('click', function () {
            $('services').appendChild(serviceRow({ title: '', line: '', href: 'contact.html' }, $('services').children.length));
        });

        $('add-phone').addEventListener('click', function () {
            var list = $('phones');
            list.appendChild(phoneRow({ number: '', label: '' }, list.children.length));
            refreshPhonePositions();
        });

        $('add-price').addEventListener('click', function () {
            $('prices').appendChild(priceRow({ label: '', value: '' }));
        });

        $('article-new').addEventListener('click', function () {
            validSession().then(function (session) { openArticle(session, null); });
        });

        $('article-close').addEventListener('click', function () {
            hide($('article-editor'));
        });

        $('article-save').addEventListener('click', function () {
            say($('article-status'), 'بيتحفظ...', 'ok');
            validSession().then(function (session) {
                return saveArticle(session).then(function (slug) {
                    return loadArticles(session).then(function () { return slug; });
                });
            }).then(function () {
                say($('article-status'), 'اتحفظ في اللوحة. الموقع بيتحدث لما البناء يشتغل.', 'ok');
            }).catch(function (error) {
                say($('article-status'), 'مش اتحفظ: ' + error.message, 'err');
            });
        });

        $('article-delete').addEventListener('click', function () {
            var slug = state.editingSlug;
            if (!slug) return;
            if (!window.confirm('تمسح المقال ده؟ الصفحة وكارتها وحطتها في خريطة الموقع هيتمسحوا.')) return;
            say($('article-status'), 'بيمسح...', 'ok');
            validSession().then(function (session) {
                return deleteArticle(session, slug).then(function () {
                    state.editingSlug = null;
                    hide($('article-editor'));
                    return loadArticles(session);
                });
            }).then(function () {
                say($('article-status'), 'اتمسح من اللوحة. الموقع بيتحدث لما البناء يشتغل.', 'ok');
            }).catch(function (error) {
                say($('article-status'), 'مش اتمسح: ' + error.message, 'err');
            });
        });

        $('photo-input').addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            if (!file) return;
            event.target.value = '';
            say($('upload-status'), 'بيرفع الصورة...', 'ok');
            validSession().then(function (session) {
                return uploadPhoto(session, file);
            }).then(function (url) {
                $('photos').appendChild(photoRow({ url: url, district: '', kind: '' }));
                say($('upload-status'), 'اترفعت. اكتب الحي ونوع الشغل، وبعدين احفظ.', 'ok');
            }).catch(function (error) {
                say($('upload-status'), 'مش اترفعت: ' + error.message, 'err');
            });
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
