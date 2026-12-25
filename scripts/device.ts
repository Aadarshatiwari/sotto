// Drives the real app on an emulator through Android's accessibility tree, as a screen reader would.
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';

const ADB = (process.env.ANDROID_HOME ?? homedir() + '/Library/Android/sdk') + '/platform-tools/adb';
export const APP = 'app.sotto.messenger';
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Node = { text: string; desc: string; id: string; x: number; y: number; cls: string; enabled: boolean };
const un = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export class Device {
  serial: string; name: string;
  constructor(serial: string, name: string, motion = false) { this.serial = serial; this.name = name; this.motion(motion); }
  adb(...a: string[]): string { return execFileSync(ADB, ['-s', this.serial, ...a], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }); }
  raw(...a: string[]): Buffer { return execFileSync(ADB, ['-s', this.serial, ...a], { maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] }); }
  sh(cmd: string): string { return this.adb('shell', cmd); }
  nodes(): Node[] {
    let xml = '';
    // The old reading goes first: a dump fails while the screen keeps moving, and an old one could pass for the current screen.
    try { xml = this.sh('rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml >/dev/null 2>&1; cat /data/local/tmp/ui.xml'); } catch { return []; }
    return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
      const g = (k: string) => un(new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? ''); const b = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(g('bounds'))!;
      return { text: g('text'), desc: g('content-desc'), id: g('resource-id'), cls: g('class'), enabled: g('enabled') === 'true', x: (Number(b[1]) + Number(b[3])) / 2, y: (Number(b[2]) + Number(b[4])) / 2 };
    });
  }
  find(want: string | RegExp): Node | undefined { const ok = (s: string) => (typeof want === 'string' ? s === want : want.test(s)); return this.nodes().find((n) => ok(n.text) || ok(n.desc) || ok(n.id)); }
  async see(want: string | RegExp, ms = 20_000): Promise<Node> {
    const end = Date.now() + ms;
    for (;;) { const n = this.find(want); if (n) return n; if (Date.now() > end) { this.shot('fail'); throw new Error(`${this.name}: never saw ${want}. On screen: ${this.nodes().map((x) => x.text || x.desc).filter(Boolean).slice(0, 30).join(' | ')}`); } await sleep(300); }
  }
  async gone(want: string | RegExp, ms = 15_000) { const end = Date.now() + ms; while (this.find(want)) { if (Date.now() > end) throw new Error(`${this.name}: still sees ${want}`); await sleep(300); } }
  /** Waits until the target stops moving, or a banner sliding in would shift it from under the tap. */
  async still(want: string | RegExp, ms?: number): Promise<Node> { let n = await this.see(want, ms); for (let i = 0; i < 8; i++) { const m = await this.see(want, ms); if (m.x === n.x && m.y === n.y) return m; n = m; } return n; }
  async tap(want: string | RegExp, ms?: number) { const n = await this.still(want, ms); this.sh(`input tap ${n.x} ${n.y}`); await sleep(350); }
  /** Records for a moment and sends. The screen redraws all the time while recording, so it can't be read then: send sits where the microphone was. */
  async voice(ms = 2500, during?: () => void) { const n = await this.still('Record a voice note'); this.sh(`input tap ${n.x} ${n.y}`); await sleep(1500); if (this.sh('dumpsys activity activities | grep -m1 ResumedActivity').includes('permission')) await this.tap('While using the app'); await sleep(ms); during?.(); this.sh(`input tap ${n.x} ${n.y}`); await sleep(400); }
  async hold(want: string | RegExp) { const n = await this.still(want); this.sh(`input swipe ${n.x} ${n.y} ${n.x} ${n.y} 700`); await sleep(400); }
  async type(field: string, text: string) { await this.tap(field); this.sh(`input text '${text.replace(/ /g, '%s')}'`); await sleep(300); }
  back() { this.sh('input keyevent 4'); }
  launch() { this.sh(`am start -W -n ${APP}/.MainActivity`); }
  kill() { this.sh(`am force-stop ${APP}`); }
  /** Clearing data while the app is on screen makes Android close the next launch, so leave it first. */
  async reset() { this.kill(); this.sh('input keyevent 3'); await sleep(800); this.sh(`pm clear ${APP}`); this.sh(`pm grant ${APP} android.permission.POST_NOTIFICATIONS`); await sleep(1200); this.launch(); }
  /** Off for tests that read the screen, which must stand still. On to film how the app really moves. */
  motion(on: boolean) { for (const k of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) this.sh(`settings put global ${k} ${on ? 1 : 0}`); }
  net(on: boolean) { this.sh(`cmd connectivity airplane-mode ${on ? 'disable' : 'enable'}`); }
  shot(name: string): string { const p = `artifacts/${this.name}-${name}.png`; execFileSync('mkdir', ['-p', 'artifacts']); execFileSync('/bin/sh', ['-c', `"${ADB}" -s ${this.serial} exec-out screencap -p > "${p}"`]); return p; }
}
export async function mailCode(email: string, after: number): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = (await (await fetch(`${process.env.SOTTO_MAIL ?? 'http://127.0.0.1:58025'}/api/v1/search?query=${encodeURIComponent('to:' + email)}`)).json()) as { messages: { ID: string; Created: string; Snippet: string }[] };
    const m = r.messages.find((x) => Date.parse(x.Created) >= after); const c = m && /\b(\d{6})\b/.exec(m.Snippet); if (c) return c[1]!; await sleep(250);
  }
  throw new Error('no email for ' + email);
}
export async function signUp(d: Device, name: string) {
  await d.reset();
  const email = `${name}@example.test`, t = Date.now() - 2000;
  await d.see('email', 60_000); await d.type('email', email); await d.tap('Send code'); await d.see('code'); await d.type('code', await mailCode(email, t)); await d.tap('Continue');
  await d.see('username'); await d.type('username', name); d.sh('input keyevent 111'); await sleep(400); await d.tap('Create account'); await d.see(/quiet in here/, 40_000);
}
