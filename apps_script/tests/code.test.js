// Çalıştırma: node --test apps_script/tests/code.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const file = path.join(__dirname, '..', 'Code.gs');
const load = () => {
  const mod = new Module(file);
  mod._compile(fs.readFileSync(file, 'utf8'), file);
  return mod.exports;
};
const c = load();

const message = (over = {}) => JSON.stringify({
  id: '1', subject: null, createdDateTime: '2026-12-29T08:00:00.000Z', webUrl: 'https://teams.microsoft.com/l/message/1',
  from: { user: { displayName: 'Ayşe Hoca' } },
  body: { contentType: 'html', content: '<p>Final <b>12 Ocak</b> 14:00&nbsp;&amp; D1</p><p>Başarılar</p>' },
  attachments: [{ name: 'konular.pdf' }, { name: null }], ...over,
});

test('mesaj sadeleştirilir', () => {
  const m = c.parseMessage('CENG311__1.json', message());
  assert.equal(m.course, 'CENG311');
  assert.equal(m.sender, 'Ayşe Hoca');
  assert.equal(m.text, 'Final 12 Ocak 14:00 & D1\nBaşarılar');
  assert.deepEqual(m.attachments, ['konular.pdf']);
});

test('uygulama iletisi ve boş gövde çökmez', () => {
  const m = c.parseMessage('X__2.json', message({ from: { application: { displayName: 'Assignments' } }, body: null, attachments: null }));
  assert.equal(m.sender, 'Assignments');
  assert.equal(m.text, '');
});

test('https olmayan bağlantı atılır', () => {
  assert.equal(c.parseMessage('X__1.json', message({ webUrl: 'javascript:x' })).link, '');
});

test('geçersiz ve geçmiş tarihler atılır, aynı gün kalır', () => {
  const ev = (date, time = '') => ({ title: 't', kind: 'exam', date, time, endTime: '' });
  const out = c.cleanEvents([ev('2027-02-30'), ev('yarın'), ev('2026-12-28'), ev('2026-12-29'), ev('2027-01-12', '25:00')], '2026-12-29T08:00:00Z');
  assert.deepEqual(out.map((e) => [e.date, e.time]), [['2026-12-29', ''], ['2027-01-12', '']]);
});

test('gece yarısı sonrası gönderide gün Türkiye saatine göredir', () => {
  const e = [{ title: 't', kind: 'exam', date: '2026-12-29', time: '', endTime: '' }];
  assert.equal(c.cleanEvents(e, '2026-12-29T21:30:00Z').length, 0); // TR'de 30 Aralık
});

test('teslim saatinde biter, sınav bir saat sürer, saatsiz tüm gündür', () => {
  const base = { title: 't', date: '2027-01-12', endTime: '' };
  const hw = c.eventTimes({ ...base, kind: 'assignment', time: '23:59' });
  assert.equal(hw.end.toISOString(), '2027-01-12T20:59:00.000Z');
  const ex = c.eventTimes({ ...base, kind: 'exam', time: '14:00' });
  assert.equal(ex.end - ex.start, 3600e3);
  assert.equal(c.eventTimes({ ...base, kind: 'exam', time: '' }), null);
});

test('Telegram metni kaçışlıdır ve durumu gösterir', () => {
  const m = c.parseMessage('CENG311__1.json', message());
  const event = { title: 'Final <x>', kind: 'exam', date: '2027-01-12', time: '14:00', endTime: '' };
  const out = c.formatTelegram(m, { summary: 'a < b', isChange: true, events: [] }, [{ event, status: 'added' }]);
  assert.match(out, /a &lt; b/);
  assert.match(out, /12\.01\.2027 14:00<\/b> Final &lt;x&gt; \(takvime eklendi\)/);
  assert.match(out, /eski kaydı/);
});

test('en kötü durumda bile Telegram sınırı aşılmaz', () => {
  const m = c.parseMessage('CENG311__1.json', message({ subject: 's'.repeat(999), body: { contentType: 'text', content: 'ğ'.repeat(20000) } }));
  const event = { title: 'x'.repeat(120), kind: 'exam', date: '2027-01-12', time: '14:00', endTime: '' };
  const out = c.formatTelegram(m, null, Array(10).fill({ event, status: 'failed' }));
  assert.ok(out.replace(/<[^>]+>/g, '').length <= 4096);
  assert.match(out, /Özet çıkarılamadı/);
});

test('Gemini yanıtı okunur, bozuk yanıt hata verir', () => {
  const wrap = (text) => ({ candidates: [{ content: { parts: [{ text: 'düşünce', thought: true }, { text }] } }] });
  assert.equal(c.parseGeminiResponse(wrap('{"summary":"ok","isChange":false,"events":[]}')).summary, 'ok');
  assert.throws(() => c.parseGeminiResponse({}));
  assert.throws(() => c.parseGeminiResponse(wrap('{"summary":1}')));
});

const post = (id, at, over = {}) => ({
  id, messageType: 'message', createdDateTime: at, from: { user: { displayName: 'Ayşe Hoca' } },
  body: { contentType: 'text', content: 'gönderi ' + id }, attachments: [], replies: [], webUrl: 'https://teams.microsoft.com/' + id, ...over,
});
const reply = (id, at, name, content) => post(id, at, { from: { user: { displayName: name } }, body: { contentType: 'text', content } });

test('dökümden yalnızca yeni gönderi ve yanıtlar ayrılır', () => {
  const raw = [
    post('eski', '2026-12-01T10:00:00Z', { replies: [reply('r2', '2026-12-29T09:00:00Z', 'Ayşe Hoca', 'Evet, dahil'), reply('r1', '2026-12-28T09:00:00Z', 'Öğrenci', 'Dahil mi?')] }),
    post('yeni', '2026-12-29T08:30:00.5Z'),
    post('okunmus', '2026-12-28T07:00:00Z'),
    post('sistem', '2026-12-29T08:40:00Z', { messageType: 'unknownFutureValue' }),
    post('silinmis', '2026-12-29T08:50:00Z', { deletedDateTime: '2026-12-29T08:51:00Z' }),
  ];
  const { units, seen } = c.splitSnapshot(raw, '2026-12-29T08:30:00Z');
  assert.deepEqual(units.map((u) => [u.id.split('-')[0], u.isNew, u.newReplyIds]), [['yeni', true, []], ['eski', false, ['r2']]]);
  assert.equal(seen, '2026-12-29T09:00:00.000Z');
  // Aynı döküm bir daha gelirse tekrar bildirim olmaz.
  assert.equal(c.splitSnapshot(raw, seen).units.length, 0);
});

test('yanıt, sorusuyla birlikte işlenir ve yanıtlayan gösterilir', () => {
  const raw = [post('g', '2026-12-01T10:00:00Z', { replies: [
    reply('r1', '2026-12-28T09:00:00Z', 'Öğrenci', '5. konu dahil mi?'), reply('r2', '2026-12-29T09:00:00Z', 'Ayşe Hoca', 'Evet, dahil')] })];
  const unit = c.splitSnapshot(raw, '2026-12-29T00:00:00Z').units[0];
  const m = c.parseMessage('CENG463 Hackathon 1__g.json', JSON.stringify(unit));
  assert.equal(m.course, 'CENG463');
  assert.equal(m.date, '2026-12-29T09:00:00Z');
  const sent = JSON.parse(c.buildGeminiRequest(m).contents[0].parts[0].text);
  assert.equal(sent.gonderi.yeni, false);
  assert.deepEqual(sent.oncekiYanitlar, ['5. konu dahil mi?']);
  assert.equal(sent.yeniYanitlar[0].metin, 'Evet, dahil');
  assert.doesNotMatch(JSON.stringify(sent), /Ayşe|Öğrenci/); // adlar Gemini'ye gitmez
  const out = c.formatTelegram(m, null, []);
  assert.match(out, /💬 <b>CENG463 Hackathon 1<\/b> — Ayşe Hoca \(yanıt\)\n<b>gönderi g<\/b>/);
  assert.match(out, /Evet, dahil/);
});

test('ödev kartının başlığı ve son tarihi okunur', () => {
  const card = { type: 'AdaptiveCard', body: [{ items: [{ type: 'TextBlock', text: 'Take-Home Midterm' }] },
    { items: [{ columns: [{ items: [{ type: 'TextBlock', text: 'Son Tarih 8 Oca' }] }] }] }], actions: [{ title: 'Ödevi görüntüle' }] };
  const at = [{ contentType: 'application/vnd.microsoft.card.adaptive', name: null, content: JSON.stringify(card) }];
  const m = c.parseMessage('CENG463__1.json', message({ body: { contentType: 'html', content: '<attachment id="x"></attachment>' }, attachments: at }));
  assert.equal(m.text, 'Take-Home Midterm\nSon Tarih 8 Oca');
  assert.deepEqual(m.attachments, []);
  at[0].content = 'bozuk';
  assert.equal(c.parseMessage('CENG463__1.json', message({ body: null, attachments: at })).text, '');
});

test('yalnızca önemsiz yanıtlar sessizdir', () => {
  const minor = { isMinor: true, isChange: false };
  assert.equal(c.isSilent({ isNew: false }, minor, []), true);
  assert.equal(c.isSilent({ isNew: true }, minor, []), false);
  assert.equal(c.isSilent({ isNew: false }, minor, [{}]), false);
  assert.equal(c.isSilent({ isNew: false }, null, []), false);
});

test('model yoğunsa ya da yanıt vermezse yedeğe geçilir ve çalışma boyunca orada kalınır', () => {
  const reply = (code) => ({
    getResponseCode: () => code,
    getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"summary":"özet","events":[]}' }] } }] }),
  });
  global.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k === 'GEMINI_API_KEY' ? 'test' : null) }) };
  const failures = [() => reply(503), () => reply(429), () => { throw new Error('Timeout'); }];
  failures.forEach((fail) => {
    const fresh = load(); // her Apps Script çalışması temiz başlar
    const models = [];
    global.UrlFetchApp = { fetch: (url) => {
      models.push(url.match(/models\/(.+):/)[1]);
      return models.length === 1 ? fail() : reply(200);
    } };
    const m = fresh.parseMessage('CENG311__1.json', message());
    assert.equal(fresh.analyze_(m).summary, 'özet');
    assert.equal(fresh.analyze_(m).summary, 'özet');
    assert.deepEqual(models, ['gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite']);
  });
});
