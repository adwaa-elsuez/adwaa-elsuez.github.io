(function () {
    'use strict';

    var CONFIG = window.ADWAA_CONFIG || {};
    var form = document.getElementById('request-form');
    if (!form) return;

    var statusEl = document.getElementById('request-status');
    var locBtn = document.getElementById('use-location');
    var locState = document.getElementById('location-state');
    var submitBtn = document.getElementById('r-submit');
    var coords = null;
    var startedAt = Date.now();
    var sending = false;

    function fillServices() {
        var select = document.getElementById('r-service');
        if (!select || select.getAttribute('data-filled') === '1') return false;
        var content = window.ADWAA_CONTENT || {};
        var services = Array.isArray(content.services) ? content.services.filter(function (s) { return s && text(s.title); }) : [];
        if (!services.length) return false;
        select.innerHTML = '';
        var first = document.createElement('option');
        first.value = '';
        first.textContent = 'اختار الخدمة';
        select.appendChild(first);
        services.forEach(function (s) {
            var o = document.createElement('option');
            o.value = text(s.title);
            o.textContent = text(s.title);
            select.appendChild(o);
        });
        select.setAttribute('data-filled', '1');
        return true;
    }

    try { fillDistricts(); } catch (districtError) { /* the form still works without the list */ }

    if (!fillDistricts()) {
        var dtries = 0;
        var dtimer = window.setInterval(function () {
            dtries += 1;
            if (fillDistricts() || dtries > 20) window.clearInterval(dtimer);
        }, 150);
    }

    try { fillServices(); } catch (serviceError) { /* the form still works without the list */ }

    if (!fillServices()) {
        var tries = 0;
        var timer = window.setInterval(function () {
            tries += 1;
            if (fillServices() || tries > 20) window.clearInterval(timer);
        }, 150);
    }

    function fillDistricts() {
        var select = document.getElementById('r-district');
        if (!select || select.getAttribute('data-filled') === '1') return false;
        var content = window.ADWAA_CONTENT || {};
        var list = Array.isArray(content.districts)
            ? content.districts.map(function (d) { return text(d); }).filter(Boolean)
            : [];
        if (!list.length) list = ['السويس', 'الأربعين', 'فيصل', 'عتاقة', 'الجناين'];
        select.innerHTML = '';
        var first = document.createElement('option');
        first.value = '';
        first.textContent = 'اختار المنطقة';
        select.appendChild(first);
        list.forEach(function (name) {
            var o = document.createElement('option');
            o.value = name;
            o.textContent = name;
            select.appendChild(o);
        });
        select.setAttribute('data-filled', '1');
        return true;
    }

    function text(v) { return (v === null || v === undefined) ? '' : String(v).trim(); }
    function digits(v) { return String(v || '').replace(/[^\d]/g, ''); }

    function egPhone(raw) {
        var d = digits(raw);
        if (d.indexOf('0020') === 0) d = d.slice(4);
        else if (d.indexOf('20') === 0 && d.length >= 12) d = '0' + d.slice(2);
        return /^01[0125][0-9]{8}$/.test(d) ? d : '';
    }

    function say(msg, kind) {
        if (!statusEl) return;
        statusEl.textContent = msg;
        statusEl.className = 'status show ' + (kind || 'ok');
    }

    function endPoint() {
        return String(CONFIG.supabaseUrl || '').replace(/\/$/, '') + '/rest/v1/' + (CONFIG.requestsTable || 'a11_requests');
    }

    function waNumber() {
        var content = window.ADWAA_CONTENT || {};
        if (Array.isArray(content.phones)) {
            var first = content.phones.filter(function (p) { return p && digits(p.number); })[0];
            if (first) return digits(first.number);
        }
        return digits(content.whatsapp || '');
    }

    var PERMISSION_HELP = 'المتصفح رفض الموقع: دوس على القفل جنب العنوان فوق واسمح. على آيفون: الإعدادات ← سفاري ← الموقع.';
    var OFF_HELP = 'افتح قائمة الإشعارات من فوق الشاشة واسحب لتحت، ودوس أيقونة الموقع (GPS) لحد ما تبقى مفتوحة، وبعدين اضغط «جرّب تاني».';
    var ADDRESS_LINE = 'أو اكتب المنطقة والشارع فوق وابعت على طول.';
    var OK_TEXT = 'تمام، وصلنا موقعك. تقدر تبعت الطلب، ولو حبيت تحدده تاني اضغط الزرار.';
    var attempts = 0;

    function locSay(message, kind) {
        if (!locState) return;
        if (kind === 'loc-warn') {
            locState.innerHTML = '<span class="loc-line">' + message + '</span>' +
                '<span class="loc-line loc-line-soft">' + ADDRESS_LINE + '</span>';
        } else {
            locState.textContent = message;
        }
        locState.className = 'hint loc-hint ' + (kind || '');
    }

    function askPosition(retryLeft) {
        if (!navigator.geolocation) {
            locSay(PERMISSION_HELP, 'loc-warn');
            if (locBtn) { locBtn.disabled = false; locBtn.textContent = 'جرّب تاني'; }
            return;
        }
        locBtn.disabled = true;
        locBtn.textContent = 'بندور على موقعك...';
        locSay('بنسأل المتصفح عن موقعك، لو ظهرت رسالة اسمح بالموقع.', '');
        navigator.geolocation.getCurrentPosition(function (pos) {
            coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            attempts = 0;
            locBtn.disabled = false;
            locBtn.textContent = 'تم تحديد الموقع';
            locSay(OK_TEXT, 'loc-ok');
        }, function (error) {
            var code = error && error.code;
            if ((code === 2 || code === 3) && retryLeft > 0) {
                locSay('مش لاقيين الموقع، بنحاول تاني...', '');
                window.setTimeout(function () { askPosition(retryLeft - 1); }, 1200);
                return;
            }
            locBtn.disabled = false;
            locBtn.textContent = 'جرّب تاني';
            if (code === 1) locSay(PERMISSION_HELP, 'loc-warn');
            else locSay(OFF_HELP, 'loc-warn');
        }, { timeout: 8000, maximumAge: 60000, enableHighAccuracy: false });
    }

    if (locBtn) {
        locBtn.addEventListener('click', function () {
            attempts += 1;
            askPosition(2);
        });
    }

    function buildMessage(data) {
        var lines = ['طلب زيارة من موقع أضواء السويس'];
        lines.push('الاسم: ' + data.name);
        lines.push('الموبايل: ' + data.phone);
        if (data.service) lines.push('الخدمة: ' + data.service);
        if (data.district) lines.push('المنطقة: ' + data.district);
        if (data.area) lines.push('الشارع: ' + data.area);
        if (data.details) lines.push('الوصف: ' + data.details);
        if (data.lat && data.lng) lines.push('الموقع: https://maps.google.com/?q=' + data.lat + ',' + data.lng);
        lines.push('لو تحب، ابعت لوكيشنك الحالي هنا في الشات، ده أسهل حاجة.');
        return lines.join('\n');
    }

    function openWhatsApp(data) {
        var num = waNumber();
        if (!num) return false;
        var url = 'https://wa.me/' + num + '?text=' + encodeURIComponent(buildMessage(data));
        window.setTimeout(function () { window.location.href = url; }, 500);
        return true;
    }

    form.addEventListener('submit', function (event) {
        event.preventDefault();
        if (sending) return;

        var name = text(document.getElementById('r-name').value);
        var phoneRaw = text(document.getElementById('r-phone').value);
        var phone = egPhone(phoneRaw);
        var district = text(document.getElementById('r-district').value);
        var area = text(document.getElementById('r-area').value);
        var service = text(document.getElementById('r-service').value);
        var details = text(document.getElementById('r-details').value);
        var trap = text(document.getElementById('r-company').value);

        // honeypot, or a form filled faster than a person could: answer like success, store nothing
        if (trap || (Date.now() - startedAt) < 1500) {
            say('تم استلام طلبك. هنتواصل معاك.', 'ok');
            form.reset();
            return;
        }
        if (name.length < 2) { say('اكتب اسمك الأول.', 'err'); return; }
        if (!phone) { say('رقم الموبايل مش مظبوط. اكتبه بالشكل ده: 01xxxxxxxxx', 'err'); return; }
        if (!service) { say('اختار نوع الخدمة.', 'err'); return; }
        if (!district && !area && !coords) { say('اختار منطقتك أو اكتب الشارع، وإحنا نوصلك.', 'err'); return; }

        var payload = {
            name: name.slice(0, 80),
            phone: phone,
            district: district.slice(0, 60) || null,
            area: area.slice(0, 120) || null,
            service: service.slice(0, 60) || null,
            details: details.slice(0, 800) || null,
            lat: coords ? coords.lat : null,
            lng: coords ? coords.lng : null,
            source_page: (document.referrer || location.pathname || '').slice(0, 200)
        };

        sending = true;
        submitBtn.disabled = true;
        say('بنسجل طلبك...', 'ok');

        fetch(endPoint(), {
            method: 'POST',
            headers: {
                apikey: CONFIG.supabaseAnonKey,
                Authorization: 'Bearer ' + CONFIG.supabaseAnonKey,
                'Content-Type': 'application/json',
                Prefer: 'return=minimal'
            },
            body: JSON.stringify(payload)
        }).then(function (res) {
            if (!res.ok) throw new Error('save ' + res.status);
            var toWa = openWhatsApp(payload);
            say(toWa
                ? 'تم استلام طلبك، وفتحنا واتساب برسالة فيها بياناتك. ابعت الرسالة عشان توصلنا.'
                : 'تم استلام طلبك. هنرجعلك على الرقم اللي كتبته.', 'ok');
            form.reset();
            coords = null;
            if (locBtn) locBtn.textContent = 'حدد موقعي';
            if (locState) locState.textContent = 'الموقع اختياري: بنسأل المتصفح لما تضغط «حدد موقعي». لو رفضت، العنوان بيكفي وإحنا نوصل.';
        }).catch(function () {
            say('مش قادرين نسجل الطلب دلوقتي. جرّب تاني، أو كلّمنا على واتساب من صفحة التواصل.', 'err');
        }).then(function () {
            sending = false;
            submitBtn.disabled = false;
        });
    });
})();
