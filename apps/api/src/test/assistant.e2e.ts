import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { signReaderRequest } from '@kiu/security';
import { Harness, bearer, startHarness } from './harness';
import { seedDemo } from '../seed/demo';
import { ReaderCreds, adminToken, makeStudentUser, provisionReader, signedPost, staffToken } from './access-fixtures';

/** A stand-in for the Gemini API: records every request and answers from a script. */
class FakeGemini {
  requests: { url: string; key: string | undefined; body: any }[] = [];
  script: ((body: any) => unknown)[] = [];
  private server!: Server;
  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw);
        this.requests.push({ url: req.url ?? '', key: req.headers['x-goog-api-key'] as string | undefined, body });
        const next = this.script.shift();
        res.setHeader('Content-Type', 'application/json');
        if (!next) { res.statusCode = 503; res.end(JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'no script' } })); return; }
        res.end(JSON.stringify(next(body)));
      });
    });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() { return new Promise((r) => this.server.close(r)); }
  reset() { this.requests = []; this.script = []; }
}
const text = (t: string) => () => ({ candidates: [{ content: { role: 'model', parts: [{ text: t }] } }] });
const call = (name: string, args: Record<string, unknown> = {}) => () => ({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] } }] });
const ask = (q: string) => ({ messages: [{ role: 'user', text: q }] });
const systemOf = (body: any): string => body.systemInstruction.parts[0].text;
const toolNames = (body: any): string[] => (body.tools?.[0]?.functionDeclarations ?? []).map((d: any) => d.name);
const toolResult = (body: any) => body.contents.at(-1).parts[0].functionResponse.response.result;

function signedGet(h: Harness, creds: ReaderCreds, path: string) {
  const url = `/api/v1${path}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = randomBytes(16).toString('hex');
  return h.http().get(url).set('X-Reader-Key-Id', creds.keyId).set('X-Timestamp', ts).set('X-Nonce', nonce).set('X-Signature', signReaderRequest(creds.secret, 'GET', url, ts, nonce, ''));
}

describe('KIU Assistant (e2e)', () => {
  describe('without a Gemini key (basic mode)', () => {
    let h: Harness;
    beforeAll(async () => { h = await startHarness(); await seedDemo(h.prisma, { students: 2 }); }, 120_000);
    afterAll(async () => { await h.close(); });

    it('greets a student by name and answers from their own records', async () => {
      const s = await makeStudentUser(h, { examCleared: false });
      const intro = await h.http().get('/api/v1/assistant/intro').set(bearer(s.token)).expect(200);
      expect(intro.body.enabled).toBe(false);
      expect(intro.body.greeting).toContain(s.student.regNo);
      const r = await h.http().post('/api/v1/assistant/chat').set(bearer(s.token)).send(ask('Can I sit my exams?')).expect(200);
      expect(r.body.mode).toBe('basic');
      expect(r.body.reply).toContain('You do not have a card yet');
      expect(r.body.reply).toMatch(/exam hall/i);
    });

    it('requires a signed-in person and a question as the last turn', async () => {
      await h.http().post('/api/v1/assistant/chat').send(ask('hi')).expect(401);
      const s = await makeStudentUser(h);
      await h.http().post('/api/v1/assistant/chat').set(bearer(s.token)).send({ messages: [{ role: 'model', text: 'hello' }] }).expect(400);
      await h.http().post('/api/v1/assistant/chat').set(bearer(s.token)).send({ messages: [{ role: 'user', text: 'x'.repeat(2001) }] }).expect(400);
    });
  });

  describe('with Gemini', () => {
    let h: Harness;
    const fake = new FakeGemini();
    beforeAll(async () => {
      const base = await fake.start();
      h = await startHarness({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-test', GEMINI_API_BASE: base });
      await seedDemo(h.prisma, { students: 2 });
    }, 120_000);
    afterAll(async () => { await h.close(); await fake.stop(); });
    beforeEach(() => fake.reset());

    it('sends a student only their own records, with the key in a header', async () => {
      const me = await makeStudentUser(h, { registered: false });
      const other = await makeStudentUser(h);
      fake.script.push(text('You are not registered this semester. Visit the Academic Registry.'));
      const r = await h.http().post('/api/v1/assistant/chat').set(bearer(me.token)).send(ask('Why was I refused at the lab?')).expect(200);
      expect(r.body).toEqual({ mode: 'ai', reply: 'You are not registered this semester. Visit the Academic Registry.' });

      const req = fake.requests[0]!;
      expect(req.url).toBe('/v1beta/models/gemini-test:generateContent');
      expect(req.key).toBe('test-key');
      const system = systemOf(req.body);
      expect(system).toContain(me.student.regNo);
      expect(system).toContain('NOT_REGISTERED');
      expect(system).not.toContain(other.student.regNo);
      expect(toolNames(req.body)).toEqual([]); // students get no lookup tools at all
    });

    it('offers staff only the lookups their role allows and hides fee details from a librarian', async () => {
      const target = await makeStudentUser(h, { examCleared: false });
      const librarian = await staffToken(h, 'LIBRARIAN');
      fake.script.push(call('lookup_student', { query: target.student.regNo }), text('Found them.'));
      const r = await h.http().post('/api/v1/assistant/chat').set(bearer(librarian)).send(ask(`Look up ${target.student.regNo}`)).expect(200);
      expect(r.body.reply).toBe('Found them.');

      expect(toolNames(fake.requests[0]!.body).sort()).toEqual(['campus_today', 'lookup_student']);
      const result = toolResult(fake.requests[1]!.body);
      expect(result.student.reg_no).toBe(target.student.regNo);
      expect(result.eligibility_facts).toBeUndefined();
      expect(result.cards).toBeUndefined();
      expect(JSON.stringify(result)).not.toContain('exam_cleared');
    });

    it('gives Finance the eligibility facts', async () => {
      const target = await makeStudentUser(h, { examCleared: false });
      const finance = await staffToken(h, 'FINANCE_OFFICER');
      fake.script.push(call('lookup_student', { query: target.student.regNo }), text('Not cleared.'));
      await h.http().post('/api/v1/assistant/chat').set(bearer(finance)).send(ask('Is this student cleared?')).expect(200);
      expect(toolResult(fake.requests[1]!.body).eligibility_facts.exam_cleared).toBe(false);
    });

    it('refuses a lookup the role does not have, even if the model asks for it', async () => {
      const cardOfficer = await staffToken(h, 'CARD_OFFICER');
      fake.script.push(call('open_alerts'), text('I cannot see alerts.'));
      await h.http().post('/api/v1/assistant/chat').set(bearer(cardOfficer)).send(ask('Any alerts?')).expect(200);
      expect(toolNames(fake.requests[0]!.body)).not.toContain('open_alerts');
      expect(toolResult(fake.requests[1]!.body)).toEqual({ error: 'This lookup is not available to your role.' });
    });

    it('falls back to a basic answer when Gemini fails', async () => {
      const s = await makeStudentUser(h);
      const r = await h.http().post('/api/v1/assistant/chat').set(bearer(s.token)).send(ask('I lost my phone')).expect(200);
      expect(r.body.mode).toBe('basic');
      expect(r.body.reply).toContain('Report my card lost');
    });

    it('helps a reader operator without exposing student identities', async () => {
      const reader = await provisionReader(h, await adminToken(h), 'GATE', 'GATE-MAIN');
      const intro = await signedGet(h, reader, '/assistant/reader/intro').expect(200);
      expect(intro.body.greeting).toContain('Campus Gate');
      fake.script.push(text('Allow the camera in the browser.'));
      const r = await signedPost(h, reader, '/assistant/reader/chat', { operatorName: 'Okello', messages: [{ role: 'user', text: 'Camera will not start' }] }).expect(200);
      expect(r.body.reply).toBe('Allow the camera in the browser.');
      const system = systemOf(fake.requests[0]!.body);
      expect(system).toContain(reader.code);
      expect(system).toContain('Okello');
      expect(toolNames(fake.requests[0]!.body)).toEqual([]);
      // an unsigned caller gets nothing
      await h.http().post('/api/v1/assistant/reader/chat').send(ask('hi')).expect(401);
    });
  });
});
