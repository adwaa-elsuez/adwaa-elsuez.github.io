(function () {
    'use strict';

    var CONFIG = window.ADWAA_CONFIG || {};
    var DEFAULTS = window.ADWAA_DEFAULTS || {};

    function text(value) {
        return (value === null || value === undefined) ? '' : String(value).trim();
    }

    function digits(raw) {
        var d = String(raw || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
        if (d.indexOf('00') === 0) d = d.slice(2);
        return d;
    }

    function waHref(content, message) {
        var d = digits(content.whatsapp);
        if (!d) return '';
        return 'https://wa.me/' + d + '?text=' + encodeURIComponent(message || '');
    }

    function merge(base, saved) {
        var out = {};
        Object.keys(base).forEach(function (k) { out[k] = base[k]; });
        Object.keys(saved || {}).forEach(function (k) {
            if (saved[k] !== null && saved[k] !== undefined) out[k] = saved[k];
        });
        return out;
    }

    function fetchContent() {
        if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) return Promise.resolve(null);
        var url = CONFIG.supabaseUrl.replace(/\/$/, '') + '/rest/v1/' + (CONFIG.table || 'site_content') +
            '?id=eq.1&select=content';
        return fetch(url, {
            headers: {
                apikey: CONFIG.supabaseAnonKey,
                Authorization: 'Bearer ' + CONFIG.supabaseAnonKey
            }
        }).then(function (res) {
            if (!res.ok) throw new Error('content ' + res.status);
            return res.json();
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) return null;
            return rows[0].content || null;
        }).catch(function () { return null; });
    }

    var PAGE = document.body.getAttribute('data-page') || 'home';
    var pageMessages = {
        home: 'السلام عليكم، عايز أستفسر عن شغل كهرباء في السويس.',
        taasis: 'السلام عليكم، عايز أعرف تفاصيل تأسيس كهرباء شقة/فيلا في السويس.',
        siyana: 'السلام عليكم، عندي عطل كهرباء في السويس وعايز حد يبص عليه.',
        idaa: 'السلام عليكم، عايز أعرف عن تركيب إضاءة في السويس.',
        aamal: 'السلام عليكم، شفت الأعمال وعايز أعرف تفاصيل أكتر.',
        contact: 'السلام عليكم، عايز أكلّم حد عن شغل كهرباء في السويس.'
    };

    function render(content) {
        window.ADWAA_CONTENT = content;
        var brand = text(content.brand) || DEFAULTS.brand;
        var tagline = text(content.tagline) || DEFAULTS.tagline;
        var message = pageMessages[PAGE] || pageMessages.home;
        var wa = waHref(content, message);

        document.querySelectorAll('[data-brand]').forEach(function (el) { el.textContent = brand; });
        document.querySelectorAll('[data-tagline]').forEach(function (el) { el.textContent = tagline; });
        document.title = document.title.replace('__BRAND__', brand).replace('__TAGLINE__', tagline);

        // WhatsApp links: real link when a number is saved, otherwise the WhatsApp control is removed
        // and the fallback control takes its place so nothing on the page is a dead button.
        document.querySelectorAll('[data-wa]').forEach(function (el) {
            if (wa) {
                el.setAttribute('href', wa);
                el.setAttribute('rel', 'noopener');
                el.setAttribute('target', '_blank');
            } else {
                el.remove();
            }
        });
        document.querySelectorAll('[data-no-wa]').forEach(function (el) {
            if (wa) el.remove();
        });

        // warranty slot
        var warranty = text(content.warranty);
        document.querySelectorAll('[data-warranty]').forEach(function (el) {
            if (warranty) {
                el.textContent = 'ضمان ' + warranty;
                el.classList.remove('chip-slot');
            } else {
                el.remove();
            }
        });

        // districts
        var districts = Array.isArray(content.districts) ? content.districts.filter(function (d) { return text(d); }) : [];
        document.querySelectorAll('[data-districts]').forEach(function (el) {
            el.innerHTML = '';
            districts.forEach(function (d) {
                var span = document.createElement('span');
                span.textContent = text(d);
                el.appendChild(span);
            });
        });
        document.querySelectorAll('[data-districts-line]').forEach(function (el) {
            if (districts.length) {
                el.textContent = districts.join('، ');
            } else {
                el.remove();
            }
        });
        document.querySelectorAll('[data-districts-section]').forEach(function (el) {
            if (!districts.length) el.remove();
        });

        // services
        var services = Array.isArray(content.services) ? content.services.filter(function (s) { return text(s && s.title); }) : [];
        document.querySelectorAll('[data-services]').forEach(function (el) {
            el.innerHTML = '';
            services.forEach(function (s) {
                var a = document.createElement('a');
                a.className = 'card';
                a.href = text(s.href) || 'contact.html';
                var h = document.createElement('h3');
                h.textContent = text(s.title);
                a.appendChild(h);
                if (text(s.line)) {
                    var p = document.createElement('p');
                    p.textContent = text(s.line);
                    a.appendChild(p);
                }
                var more = document.createElement('span');
                more.className = 'more';
                more.textContent = 'التفاصيل ←';
                a.appendChild(more);
                el.appendChild(a);
            });
        });
        document.querySelectorAll('[data-service-title]').forEach(function (el) {
            var key = el.getAttribute('data-service-title');
            var found = services.filter(function (s) { return text(s.key) === key; })[0];
            if (found) el.textContent = text(found.title);
        });

        // hours and night calls
        var hours = text(content.hours);
        var night = text(content.night_calls);
        document.querySelectorAll('[data-hours]').forEach(function (el) {
            if (hours) { el.textContent = hours; } else { el.closest('[data-row]').remove(); }
        });
        document.querySelectorAll('[data-night]').forEach(function (el) {
            if (night) { el.textContent = night; } else { el.closest('[data-row]').remove(); }
        });

        document.querySelectorAll('[data-hours-section]').forEach(function (el) {
            if (!hours && !night) el.remove();
        });

        // prices
        var prices = Array.isArray(content.prices) ? content.prices.filter(function (p) { return text(p && p.label); }) : [];
        document.querySelectorAll('[data-prices]').forEach(function (el) {
            var section = el.closest('section');
            if (!prices.length) { if (section) section.remove(); return; }
            el.innerHTML = '';
            prices.forEach(function (p) {
                var row = document.createElement('div');
                row.className = 'price-row';
                var label = document.createElement('span');
                label.textContent = text(p.label);
                var value = document.createElement('b');
                value.textContent = text(p.value);
                row.appendChild(label);
                row.appendChild(value);
                el.appendChild(row);
            });
        });

        // photos
        var photos = Array.isArray(content.photos) ? content.photos.filter(function (p) { return text(p && p.url); }) : [];
        document.querySelectorAll('[data-photos]').forEach(function (el) {
            var empty = el.parentElement.querySelector('[data-photos-empty]');
            if (!photos.length) {
                el.remove();
                if (empty) empty.style.display = '';
                return;
            }
            if (empty) empty.style.display = 'none';
            el.innerHTML = '';
            photos.forEach(function (p) {
                var fig = document.createElement('figure');
                var img = document.createElement('img');
                img.src = text(p.url);
                img.alt = [text(p.kind), text(p.district)].filter(Boolean).join(' - ');
                img.loading = 'lazy';
                fig.appendChild(img);
                var cap = document.createElement('figcaption');
                cap.textContent = [text(p.kind), text(p.district)].filter(Boolean).join(' · ');
                fig.appendChild(cap);
                el.appendChild(fig);
            });
        });
        document.querySelectorAll('[data-gallery-section]').forEach(function (el) {
            if (!photos.length && el.getAttribute('data-gallery-section') === 'home') el.remove();
        });

        // structured data, built only from facts that are actually saved
        var ld = {
            '@context': 'https://schema.org',
            '@type': 'Electrician',
            name: brand,
            description: tagline,
            areaServed: districts.map(function (d) { return { '@type': 'Place', name: text(d) + '، السويس' }; })
        };
        if (digits(content.whatsapp)) ld.telephone = '+' + digits(content.whatsapp);
        var script = document.createElement('script');
        script.type = 'application/ld+json';
        script.textContent = JSON.stringify(ld);
        document.head.appendChild(script);

        // sticky mobile contact bar: only rendered when a number is saved, so it is never a dead button
        var barNumber = digits(content.whatsapp);
        var oldBar = document.querySelector('.contact-bar');
        if (oldBar) oldBar.remove();
        document.body.classList.remove('has-contact-bar');
        if (barNumber) {
            var bar = document.createElement('div');
            bar.className = 'contact-bar';
            bar.setAttribute('role', 'group');
            bar.setAttribute('aria-label', 'تواصل سريع');
            var call = document.createElement('a');
            call.className = 'contact-bar-btn contact-bar-call';
            call.href = 'tel:+' + barNumber;
            call.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8c1.4 2.8 3.8 5.2 6.6 6.6l2.2-2.2c.3-.3.7-.4 1.1-.2 1.2.4 2.5.6 3.8.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.6.6 3.8.1.4 0 .8-.2 1.1l-2.3 1.9z"/></svg><span>اتصال</span>';
            var wabtn = document.createElement('a');
            wabtn.className = 'contact-bar-btn contact-bar-wa';
            wabtn.href = wa || ('https://wa.me/' + barNumber);
            wabtn.rel = 'noopener';
            wabtn.target = '_blank';
            wabtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.5-5.9c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-3.2-2.8c-.1-.2 0-.4.1-.5l.5-.6c.1-.2.1-.3 0-.5l-.7-1.6c-.1-.3-.3-.3-.5-.3h-.5c-.2 0-.5.1-.7.4-.3.3-.9 1-.9 2.3 0 1.3 1 2.6 1.1 2.8.1.2 1.8 2.9 4.5 3.9 2.2.8 2.6.7 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2-.1-.1-.2-.2-.4-.3z"/></svg><span>واتساب</span>';
            bar.appendChild(call);
            bar.appendChild(wabtn);
            document.body.appendChild(bar);
            document.body.classList.add('has-contact-bar');
        }

        // mobile nav
        var toggle = document.querySelector('.nav-toggle');
        var nav = document.querySelector('.nav');
        if (toggle && nav) {
            toggle.addEventListener('click', function () { nav.classList.toggle('open'); });
        }
    }

    function boot() {
        fetchContent().then(function (saved) {
            var content = merge(DEFAULTS, saved || {});
            render(content);
            document.documentElement.setAttribute('data-ready', '1');
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
