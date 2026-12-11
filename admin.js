(function () {
    'use strict';

    var CONFIG = window.ADWAA_CONFIG || {};
    var DEFAULTS = window.ADWAA_DEFAULTS || {};
    var db = null;
    var state = { content: null, session: null };

    var $ = function (id) { return document.getElementById(id); };

    function status(el, message, kind) {
        el.textContent = message;
        el.className = 'status show ' + (kind || 'ok');
    }

    function hide(el) { el.style.display = 'none'; }
    function show(el) { el.style.display = ''; }

    function text(v) { return (v === null || v === undefined) ? '' : String(v).trim(); }

    function clone(o) { return JSON.parse(JSON.stringify(o)); }

    function merged(saved) {
        var out = clone(DEFAULTS);
        Object.keys(saved || {}).forEach(function (k) {
            if (saved[k] !== null && saved[k] !== undefined) out[k] = saved[k];
        });
        return out;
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

    /* ---------- form <-> content ---------- */

    function fillForm(content) {
        $('whatsapp').value = text(content.whatsapp);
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
            brand: DEFAULTS.brand,
            tagline: DEFAULTS.tagline,
            city: DEFAULTS.city,
            whatsapp: text($('whatsapp').value),
            warranty: text($('warranty').value),
            hours: text($('hours').value),
            night_calls: text($('night').value),
            districts: text($('districts').value).split(/[،,\n]/).map(function (d) { return d.trim(); }).filter(Boolean),
            services: services,
            prices: prices,
            photos: photos
        };
    }

    /* ---------- auth ---------- */

    function showEditor(session) {
        state.session = session;
        hide($('auth-card'));
        show($('editor'));
        $('who').textContent = session.user && session.user.email ? session.user.email : CONFIG.adminEmail;
        loadContent();
    }

    function showAuth() {
        show($('auth-card'));
        hide($('editor'));
    }

    function loadContent() {
        db.from(CONFIG.table || 'site_content').select('content').eq('id', 1).maybeSingle().then(function (res) {
            if (res.error) {
                status($('save-status'), 'مش قادر أقرا المحتوى: ' + res.error.message, 'err');
                fillForm(merged({}));
                return;
            }
            state.content = merged(res.data ? res.data.content : {});
            fillForm(state.content);
        });
    }

    function save() {
        var payload = collect();
        status($('save-status'), 'بيتحفظ...', 'ok');
        db.from(CONFIG.table || 'site_content').upsert({
            id: 1,
            content: payload,
            updated_at: new Date().toISOString()
        }).then(function (res) {
            if (res.error) {
                status($('save-status'), 'مش اتحفظ: ' + res.error.message, 'err');
                return;
            }
            status($('save-status'), 'اتحفظ. الموقع هيوريك التعديل على طول.', 'ok');
        });
    }

    function uploadPhoto(file) {
        var bucket = CONFIG.bucket || 'work-photos';
        var name = Date.now() + '-' + file.name.replace(/[^\w.\-]+/g, '-');
        status($('upload-status'), 'بيرفع الصورة...', 'ok');
        db.storage.from(bucket).upload(name, file, { upsert: false, cacheControl: '31536000' }).then(function (res) {
            if (res.error) {
                status($('upload-status'), 'مش اترفعت: ' + res.error.message, 'err');
                return;
            }
            var pub = db.storage.from(bucket).getPublicUrl(name);
            var url = pub.data ? pub.data.publicUrl : '';
            $('photos').appendChild(photoRow({ url: url, district: '', kind: '' }));
            status($('upload-status'), 'اترفعت. اكتب الحي ونوع الشغل، وبعدين احفظ.', 'ok');
        });
    }

    function boot() {
        if (!window.supabase || !CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) {
            show($('not-configured'));
            hide($('auth-card'));
            hide($('editor'));
            return;
        }
        db = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
        $('email').value = CONFIG.adminEmail || '';

        db.auth.getSession().then(function (res) {
            if (res.data && res.data.session) showEditor(res.data.session);
            else showAuth();
        });

        db.auth.onAuthStateChange(function (event, session) {
            if (session) showEditor(session);
            else showAuth();
        });

        $('send-link').addEventListener('click', function () {
            var email = text($('email').value);
            if (!email) {
                status($('auth-status'), 'اكتب الإيميل الأول.', 'err');
                return;
            }
            status($('auth-status'), 'بيبعت اللينك...', 'ok');
            db.auth.signInWithOtp({
                email: email,
                options: { emailRedirectTo: location.origin + location.pathname }
            }).then(function (res) {
                if (res.error) {
                    status($('auth-status'), 'مش اتبعت: ' + res.error.message, 'err');
                    return;
                }
                status($('auth-status'), 'بعتنا لينك على ' + email + '. افتحه من نفس الجهاز وهتدخل على طول.', 'ok');
            });
        });

        $('sign-out').addEventListener('click', function () {
            db.auth.signOut().then(function () { showAuth(); });
        });

        $('save').addEventListener('click', save);

        $('add-service').addEventListener('click', function () {
            $('services').appendChild(serviceRow({ title: '', line: '', href: 'contact.html' }, $('services').children.length));
        });

        $('add-price').addEventListener('click', function () {
            $('prices').appendChild(priceRow({ label: '', value: '' }));
        });

        $('photo-input').addEventListener('change', function (event) {
            var file = event.target.files && event.target.files[0];
            if (file) uploadPhoto(file);
            event.target.value = '';
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
