/* Roll kit · Bezalel Works
   Turns the Annual Membership Survey (Microsoft Forms, Open in Excel) into the church roll.
   The roll is kept locked: the pastor opens the whole roll with the pastor's key,
   and each member opens only their own entry with their mobile number and date of birth.
   The same code runs in the app (pastor's Desk, "Add new responses") and on the build machine. */
(function (root) {
  const C = root.crypto;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = u => { let s = ''; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const ITER_PASTOR = 250000, ITER_MEMBER = 60000;

  /* ---------- cleaning ---------- */
  const clean = v => v == null ? '' : String(v).replace(/\s+/g, ' ').trim();
  const multi = v => clean(v).split(';').map(clean).filter(x => x && !/^none$/i.test(x));
  const lines = v => v == null ? [] : String(v).split(/\n|,(?=\s*[A-Z])/).map(clean).filter(x => x && !/^(none|n\/a|na|-)$/i.test(x));
  function phone(v) {
    let d = String(v == null ? '' : v).replace(/\D/g, '');
    if (d.startsWith('27') && d.length === 11) d = '0' + d.slice(2);
    if (d.length === 9) d = '0' + d;
    return d.length === 10 && d[0] === '0' ? d : '';
  }
  function ymd(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') { const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000)); return t.toISOString().slice(0, 10); }
    if (v instanceof Date) return new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10);
    const s = clean(v); let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }
  const ageOn = (dob, today) => { if (!dob) return null; const [y, m, d] = dob.split('-').map(Number), [Y, M, D] = today.split('-').map(Number); return Y - y - ((M < m || (M === m && D < d)) ? 1 : 0); };
  const GIFTS = ['Service and helps', 'Teaching', 'Evangelism', 'Encouraging', 'Leadership', 'Giving', 'Hospitality', 'Administration', 'Exhortation'];

  /* rows: array of arrays, first row the survey's column headings */
  function parse(rows, opts) {
    const today = (opts && opts.today) || new Date().toISOString().slice(0, 10);
    const own = ((opts && opts.ownChurch) || '').toLowerCase();
    const h = rows[0].map(x => clean(x));
    const col = re => h.findIndex(x => re.test(x));
    const K = {
      id: col(/^ID$/i), consent: col(/^Consent/i), title: col(/^Title$/i), first: col(/^First names/i), sur: col(/^Surname/i),
      dob: col(/^Date of birth/i), gender: col(/^Gender/i), mobile: col(/^Mobile number/i), wa: col(/^WhatsApp number/i), email: col(/^Email/i),
      addr: col(/^Residential address/i), scripture: col(/^Favourite scripture/i), hymn: col(/^Favourite hymn/i), ame: col(/^Year you joined the AME/i),
      emerg: col(/^Emergency contact/i), local: col(/^Year you joined (?!the AME)/i), bapt: col(/baptised/i), full: col(/^Year you became a full member/i),
      marital: col(/^Marital status/i), wedding: col(/^Wedding date/i), spouse: col(/^Spouse.s details/i), spouseM: col(/^Spouse.s full name/i),
      kids: col(/^Your children under 18/i), adultKids: col(/^Your children aged 18/i), status: col(/^Membership status/i), home: col(/^Home church/i),
      cls: col(/^(Class|Which class)/i), iec: col(/IEC/), aux: col(/auxiliaries/i), office: col(/^Current office/i), serve: col(/^Where would you love to serve/i),
      profile: col(/service and leadership profile/i), work: col(/^Employment status/i), skills: col(/^Qualifications/i), tithe: col(/tithing/i)
    };
    const giftCols = GIFTS.map(g => col(new RegExp('^' + g, 'i')));
    const out = [], seen = new Map();
    for (const r of rows.slice(1)) {
      if (!r || r.every(x => x == null || x === '')) continue;
      const g = k => K[k] < 0 ? null : r[K[k]];
      if (!/^yes/i.test(clean(g('consent')))) continue;
      const flags = [];
      let first = clean(g('first')), surname = clean(g('sur'));
      if (/\d{6,}/.test(first)) { first = clean(first.replace(/\d{6,}/g, '')); flags.push('An ID number was typed in the first names box, so it was left out. ' + (first ? '' : 'First names are missing. ') + 'Please ask the member to correct it and delete that response in Forms.'); }
      if (surname && first.toLowerCase().split(' ').length > 1 && first.toLowerCase().endsWith(' ' + surname.toLowerCase())) first = clean(first.slice(0, -surname.length));
      const title = clean(g('title'));
      const dob = ymd(g('dob')), age = ageOn(dob, today);
      const m = {
        rid: Number(g('id')) || out.length + 1, title, first, surname,
        name: [title, first, surname].filter(Boolean).join(' '),
        dob, age, gender: clean(g('gender')), mobile: phone(g('mobile')), whatsapp: phone(g('wa')), email: clean(g('email')).toLowerCase(),
        address: clean(g('addr')), scripture: clean(g('scripture')), hymn: clean(g('hymn')), ameYear: clean(g('ame')), localYear: clean(g('local')),
        emergency: clean(g('emerg')), baptised: clean(g('bapt')), fullYear: (typeof g('full') === 'string' && ymd(g('full'))) || clean(g('full')), marital: clean(g('marital')), wedding: ymd(g('wedding')),
        spouse: clean(g('spouse')), spouseMember: clean(g('spouseM')), kids: lines(g('kids')), adultKids: lines(g('adultKids')),
        status: clean(g('status')) || 'Not given', homeChurch: clean(g('home')), cls: clean(g('cls')), iec: clean(g('iec')),
        aux: multi(g('aux')), office: multi(g('office')), serve: multi(g('serve')), profile: /^none$/i.test(clean(g('profile'))) ? '' : clean(g('profile')),
        work: clean(g('work')), skills: clean(g('skills')), tithing: clean(g('tithe')),
        gifts: Object.fromEntries(GIFTS.map((n, i) => [n, parseInt(clean(giftCols[i] < 0 ? '' : r[giftCols[i]])) || 0]))
      };
      if (m.whatsapp === m.mobile) m.whatsapp = '';
      if (!m.cls || /do not know/i.test(m.cls)) m.cls = '';
      if (m.office.some(o => /^pastor$/i.test(o)) || /^rev/i.test(title)) m.pastor = true;
      if (m.status !== 'Affiliated Member') m.homeChurch = '';
      if (!m.mobile) flags.push('No usable mobile number, so this member cannot sign in.');
      if (!dob) flags.push('No date of birth, so this member cannot sign in.');
      if (/Preparatory/i.test(m.status) && age != null && age >= 18) flags.push(`Marked Preparatory Member, but is ${age}. Preparatory is for youth through 17.`);
      if (/Full|New/i.test(m.status) && age != null && age < 18) flags.push(`Marked ${m.status}, but is ${age}. Youth through 17 are Preparatory Members.`);
      if (/single|divorced/i.test(m.marital) && (m.wedding || m.spouse)) flags.push(`Marital status is ${m.marital}, but a wedding date or spouse is given.`);
      if (m.status === 'Affiliated Member' && !clean(g('home'))) flags.push('Affiliated Member, but no home church given.');
      if (/^(\d{4})/.test(m.fullYear) && /^\d{4}/.test(m.ameYear) && +m.fullYear.slice(0, 4) < +m.ameYear.slice(0, 4)) flags.push('Became a full member before joining the AME Church, by the years given.');
      m.flags = flags;
      /* the same person completing again with a corrected date of birth: same mobile, first name and surname */
      const same = m.mobile && out.find(x => x.mobile === m.mobile && x.surname.toLowerCase() === m.surname.toLowerCase() && x.first.split(' ')[0].toLowerCase() === m.first.split(' ')[0].toLowerCase() && x.dob !== m.dob);
      if (same && same.rid < m.rid) { m.flags.push('Completed the survey again with a different date of birth (' + (same.dob || 'none') + ' before); the latest answers are used.'); out[out.indexOf(same)] = m; if (m.dob) seen.set(m.mobile + '|' + m.dob, m); continue; }
      if (same) continue;
      const key = m.mobile + '|' + m.dob;
      if (m.mobile && m.dob && seen.has(key)) { const prev = seen.get(key); if (prev.rid < m.rid) { m.flags.push('Completed the survey more than once; the latest answers are used.'); out[out.indexOf(prev)] = m; seen.set(key, m); } continue; }
      if (m.mobile && m.dob) seen.set(key, m);
      out.push(m);
    }
    out.sort((a, b) => (a.surname + a.first).localeCompare(b.surname + b.first));
    return out;
  }

  /* ---------- locking ---------- */
  async function keyFrom(secret, salt, iter) {
    const base = await C.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return C.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function lock(obj, key) { const iv = C.getRandomValues(new Uint8Array(12)); const ct = await C.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))); return { iv: b64(iv), ct: b64(ct) }; }
  async function unlock(box, key) { const pt = await C.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct)); return JSON.parse(dec.decode(pt)); }
  const normPass = p => clean(p).toLowerCase().replace(/[\s_]+/g, '-');
  async function handle(saltB64, ph, dob) { const d = await C.subtle.digest('SHA-256', enc.encode(saltB64 + '|' + ph + '|' + dob)); return b64(d).replace(/[^A-Za-z0-9]/g, '').slice(0, 24); }

  async function build(members, pass, info) {
    const salt = C.getRandomValues(new Uint8Array(16)), saltB64 = b64(salt);
    const updated = (info && info.updated) || new Date().toISOString().slice(0, 10);
    const pk = await keyFrom(normPass(pass), salt, ITER_PASTOR);
    const roll = { v: 1, church: info && info.church, updated, salt: saltB64, count: members.filter(m => !m.pastor).length, m: {} };
    roll.pastor = await lock({ check: 'roll', updated, members }, pk);
    for (const m of members) {
      for (const ph of [...new Set([m.mobile, m.whatsapp].filter(Boolean))]) {
        if (!m.dob) continue;
        const mk = await keyFrom(ph + '|' + m.dob, salt, ITER_MEMBER);
        roll.m[await handle(saltB64, ph, m.dob)] = await lock({ check: 'me', updated, member: m }, mk);
      }
    }
    return roll;
  }
  async function openPastor(roll, pass) {
    try { const k = await keyFrom(normPass(pass), unb64(roll.salt), ITER_PASTOR); const o = await unlock(roll.pastor, k); return o.check === 'roll' ? o : null; } catch (e) { return null; }
  }
  async function openMember(roll, ph, dob) {
    ph = phone(ph); if (!ph || !dob) return null;
    const box = roll.m[await handle(roll.salt, ph, dob)]; if (!box) return null;
    try { const k = await keyFrom(ph + '|' + dob, unb64(roll.salt), ITER_MEMBER); const o = await unlock(box, k); return o.member; } catch (e) { return null; }
  }
  root.RollKit = { parse, build, openPastor, openMember, phone, ymd, GIFTS };
})(typeof window !== 'undefined' ? window : globalThis);
