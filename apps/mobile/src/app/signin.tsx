import { router } from 'expo-router';
import { useApp } from '../lib/app.ts';
import { Loading, Screen } from '../ui/kit.tsx';
import { SignIn } from '../ui/SignIn.tsx';

export default function SignInAgain() { const { me } = useApp(); return <Screen title="Sign in again" scroll>{me ? <SignIn again={me.username} onDone={() => router.back()} /> : <Loading />}</Screen>; }
