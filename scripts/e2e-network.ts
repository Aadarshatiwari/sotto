// Times how quickly messages move when the phone changes network. Both phones must be signed in and know each other.
// Usage: node scripts/e2e-network.ts <name of B shown on 5570> <name of A shown on 5572> [switch | gap | dead]. Reading the screen takes about a second, so small differences mean nothing.
import { APP, Device, sleep } from './device.ts';
const [bn, an, part = 'switch'] = process.argv.slice(2); if (!bn || !an) throw new Error('two names, please');
const a = new Device('emulator-5570', 'net-a'), b = new Device('emulator-5572', 'net-b'); const id = String(Date.now()).slice(-5); let n = 0; const rules: string[] = [];
/** Packets on Wi-Fi vanish without an error, as when walking out of range. Needs a system image that allows root. */
const deaf = (on: boolean) => { for (const t of ['iptables', 'ip6tables']) for (const c of ['OUTPUT -o wlan0', 'INPUT -i wlan0']) try { a.sh(`${t} -${on ? 'I' : 'D'} ${c} -j DROP`); } catch { /* the rule was not there */ } };
async function say(from: Device, to: Device): Promise<string> {
  const text = `n${id}x${++n}`; const f = from.nodes().find((x) => x.id === 'message')!;
  from.sh(`input tap ${f.x} ${f.y}`); from.sh(`input text ${text}`); const s = from.nodes().find((x) => x.desc === 'Send')!; const sent = Date.now(); from.sh(`input tap ${s.x} ${s.y}`);
  try { await to.see(new RegExp(`They: ${text}`, "i"), 45_000); return `${((Date.now() - sent) / 1000).toFixed(1)} s`; } catch { return `not within 45 s`; }
}
a.adb('root'); await sleep(2500); deaf(false); a.sh('svc wifi enable; svc data enable');
for (const [d, who] of [[a, bn], [b, an]] as const) { d.kill(); d.launch(); await d.tap(new RegExp(`^${who}\\.`), 40_000); await d.see('message'); }
await sleep(6000); const out: Record<string, string> = { version: a.sh(`dumpsys package ${APP} | grep -m1 versionName`).trim() };
try {
  out['normal, A to B'] = await say(a, b); out['normal, B to A'] = await say(b, a);
  if (part === 'switch') {
    deaf(true); await sleep(1000); a.sh('svc wifi disable'); await sleep(1500);
    out['just moved to mobile data, B to A'] = await say(b, a); out['then A to B'] = await say(a, b);
    deaf(false); a.sh('svc wifi enable'); await sleep(8000); out['back on Wi-Fi, B to A'] = await say(b, a); out['then A to B again'] = await say(a, b);
  }
  if (part === 'gap') { // no network at all for a while, as in a lift or between home and the street
    a.sh('svc wifi disable; svc data disable'); await sleep(45_000); a.sh('svc data enable');
    out['mobile data after 45 s without network, B to A'] = await say(b, a); out['then A to B'] = await say(a, b);
  }
  if (part === 'dead') { // the connections of this moment go silent, new ones work: what a router or mobile network does when it forgets a phone
    const ports = [...new Set([...a.sh('ss -tn').matchAll(/:(\d+)\s+\S*10\.0\.2\.2\]?:58180/g)].map((m) => m[1]!))]; if (!ports.length) throw new Error('no open connection found');
    for (const x of ports) { rules.push(`OUTPUT -p tcp --sport ${x}`, `INPUT -p tcp --dport ${x}`); } for (const r of rules) a.sh(`iptables -I ${r} -j DROP`);
    out[`${ports.length} connections went silent, A to B`] = await say(a, b); out['then B to A'] = await say(b, a);
  }
} finally { deaf(false); for (const r of rules) a.sh(`iptables -D ${r} -j DROP`); a.sh('svc wifi enable; svc data enable'); }
console.log(JSON.stringify(out, null, 1));
