import { useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { username as usernameRule } from '@sotto/protocol';
import { HttpError } from '../core/api.ts';
import { api, finishSignUp } from '../lib/app.ts';
import { Button, Field, Notice, T, useTheme } from './kit.tsx';
import { Logo } from './Logo.tsx';

const why = (e: unknown) => { const c = e instanceof HttpError ? e.code : ''; return ({ invalid_code: 'That code is wrong or has expired.', rate_limited: 'Too many tries. Wait a while and try again.', username_taken: 'That username is taken.', invite_required: 'That invite code isn’t right. Ask the person who invited you.', setup_expired: 'That took too long. Start again.', bad_request: 'Check what you typed.' } as Record<string, string>)[c] ?? 'Couldn’t reach Sotto. Check your connection and try again.'; };
/** With `again`, the same person signs back in on this phone and keeps their history. */
export function SignIn({ again, onDone }: { again?: string; onDone?: () => void }) {
  const t = useTheme(); const [step, setStep] = useState<'email' | 'code' | 'name' | 'move'>('email');
  const [email, setEmail] = useState(''), [code, setCode] = useState(''), [name, setName] = useState(''), [token, setToken] = useState(''), [invite, setInvite] = useState(''), [invited, setInvited] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [badInvite, setBadInvite] = useState(false);
  const [typing, setTyping] = useState(false); useEffect(() => { const a = Keyboard.addListener('keyboardDidShow', () => setTyping(true)), b = Keyboard.addListener('keyboardDidHide', () => setTyping(false)); return () => { a.remove(); b.remove(); }; }, []);
  const run = (f: () => Promise<void>) => async () => { setBusy(true); setError(null); setBadInvite(false); try { await f(); } catch (e) { setError(why(e)); setBadInvite(e instanceof HttpError && e.code === 'invite_required'); if (e instanceof HttpError && e.code === 'setup_expired') setStep('email'); } finally { setBusy(false); } };
  const send = run(async () => { await api.startEmail(email.trim()); setCode(''); setStep('code'); });
  const verify = run(async () => { const r = await api.verifyEmail(email.trim(), code);
    if (again) { if (r.username !== again) { setStep('email'); setError(`That email doesn’t belong to ${again}. Use the address you signed up with.`); return; } await finishSignUp(r.setupToken); onDone?.(); return; }
    setToken(r.setupToken); setInvited(!!r.invite); if (r.username) { setName(r.username); setStep('move'); } else setStep('name'); });
  const lost = <Notice>Your messages live only on this phone. If you lose it, or erase the app, your chat history is gone. Nobody can restore it, including us.</Notice>;
  return <View style={{ gap: 18, paddingTop: again ? 8 : step === 'email' && !typing ? 40 : 12 }}>
    {!again && (step === 'email' ? <View style={{ alignItems: 'center', gap: 10, paddingBottom: 10 }}><Logo size={typing ? 76 : 168} alive /><T size={typing ? 30 : 44} weight="700" accessibilityRole="header">Sotto</T><T size={19} color={t.calm}>Say it quietly.</T></View> : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 6 }}><Logo size={48} /><T size={28} weight="700" accessibilityRole="header">{{ code: 'Check your email', name: 'Pick a username', move: `Welcome back, ${name}` }[step]}</T></View>)}
    {step === 'email' && <><T dim>{again ? `Sign in as ${again} to send and receive again. Your history stays on this phone. If you use Sotto on another phone, that one is signed out.` : 'Private messages, encrypted on your phone. No phone number, no ads. We’ll email you a code to sign in.'}</T>
      <Field label="Email address" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" autoCorrect={false} onSubmitEditing={send} error={error} testID="email" /><Button title="Send code" onPress={send} busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} /></>}
    {step === 'code' && <><T dim>Enter the 6-digit code sent to {email.trim()}.</T>
      <Field label="Code" value={code} onChangeText={(x) => setCode(x.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" error={error} testID="code" /><Button title="Continue" onPress={verify} busy={busy} disabled={code.length !== 6} /><Button title="Use a different email" kind="quiet" onPress={() => { setStep('email'); setError(null); }} /></>}
    {step === 'name' && <><T dim>Choose a username. People use it to find you. The person who runs this Sotto can see it, and when you joined.</T>
      {invited && <Field label="Invite code" value={invite} onChangeText={(x) => setInvite(x.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={12} error={badInvite ? error : null} testID="invite" />}
      <Field label="Username" value={name} onChangeText={(x) => setName(x.toLowerCase())} autoCapitalize="none" autoCorrect={false} maxLength={24} error={(badInvite ? null : error) ?? (name && !usernameRule.safeParse(name).success ? '3 to 24 letters, numbers or _, starting with a letter.' : null)} testID="username" />{lost}
      <Button title="Create account" onPress={run(() => finishSignUp(token, name, invite.trim()))} busy={busy} disabled={!usernameRule.safeParse(name).success || (invited && invite.replace(/[^A-Z0-9]/g, '').length !== 8)} /></>}
    {step === 'move' && <><T dim>Using this phone signs out your old one. Your history does not move over, and your contacts will see that your security key changed.</T>{lost}{!!error && <T color={t.danger}>{error}</T>}<Button title="Use this phone" onPress={run(() => finishSignUp(token))} busy={busy} /></>}
  </View>;
}
