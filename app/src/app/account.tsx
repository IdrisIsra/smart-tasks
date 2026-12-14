import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, ChipRow, Input, Screen, SectionTitle, T } from '../components/ui';
import { friendlyAuthError, useAuth } from '../sync/AuthProvider';
import { SyncStatusCard } from '../sync/SyncStatusCard';
import { supabase } from '../sync/supabase';
import { useAppTheme } from '../theme/ThemeProvider';

type Mode = 'sign_in' | 'sign_up' | 'reset';

export default function AccountScreen() {
  const { user, ready } = useAuth();
  if (!ready)
    return (
      <Screen>
        <T muted>Loading…</T>
      </Screen>
    );
  return <Screen>{user ? <SignedIn /> : <SignInForm />}</Screen>;
}

function SignedIn() {
  const { colors } = useAppTheme();
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      <SectionTitle>Account</SectionTitle>
      <SyncStatusCard />
      <SectionTitle>Change password</SectionTitle>
      <Card>
        <Input
          label="New password"
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            setMsg(null);
          }}
          secureTextEntry
          autoComplete="new-password"
          textContentType="newPassword"
        />
        {msg ? (
          <T size={13} style={{ marginBottom: 8, color: msg.ok ? colors.success : colors.danger }}>
            {msg.text}
          </T>
        ) : null}
        <Button
          label="Save password"
          variant="ghost"
          icon="key-outline"
          disabled={password.length < 6}
          onPress={async () => {
            const { error } = await supabase.auth.updateUser({ password });
            if (error) setMsg({ ok: false, text: friendlyAuthError(error) });
            else {
              setPassword('');
              setMsg({ ok: true, text: 'Password changed.' });
            }
          }}
        />
      </Card>
      <View style={{ height: 12 }} />
      <Button label="Done" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </>
  );
}

function SignInForm() {
  const { signIn, signUp, sendPasswordReset } = useAuth();
  const { colors } = useAppTheme();
  const [mode, setMode] = useState<Mode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const emailOk = /^\S+@\S+\.\S+$/.test(email.trim());
  const canSubmit = emailOk && (mode === 'reset' || password.length >= 6) && !busy;

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'sign_in') await signIn(email, password);
      else if (mode === 'sign_up') {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) {
          setMsg({ ok: true, text: `We sent a link to ${email.trim()}. Open it to confirm your email, then sign in here.` });
          setMode('sign_in');
        }
      } else {
        await sendPasswordReset(email);
        setMsg({ ok: true, text: 'If that email has an account, a reset link is on its way. Open it, then set a new password under Account.' });
      }
    } catch (e) {
      setMsg({ ok: false, text: friendlyAuthError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SectionTitle>Account</SectionTitle>
      <Card>
        <T muted size={13} style={{ marginBottom: 12 }}>
          Sign in to keep your tasks safe and the same on your phone and on the web. The app keeps working offline and
          catches up when you’re back online. Your tasks on this device move into your account.
        </T>
        <ChipRow>
          <Chip label="Sign in" selected={mode === 'sign_in'} onPress={() => setMode('sign_in')} />
          <Chip label="Create account" selected={mode === 'sign_up'} onPress={() => setMode('sign_up')} />
          <Chip label="Forgot password" selected={mode === 'reset'} onPress={() => setMode('reset')} />
        </ChipRow>
        <View style={{ height: 12 }} />
        <Input
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          autoComplete="email"
          textContentType="emailAddress"
          inputMode="email"
        />
        {mode !== 'reset' ? (
          <Input
            label={mode === 'sign_up' ? 'Password (at least 6 characters)' : 'Password'}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
            textContentType={mode === 'sign_up' ? 'newPassword' : 'password'}
            onSubmitEditing={() => canSubmit && submit()}
          />
        ) : null}
        {msg ? (
          <T size={13} style={{ marginBottom: 10, color: msg.ok ? colors.success : colors.danger }}>
            {msg.text}
          </T>
        ) : null}
        <Button
          label={busy ? 'One moment…' : mode === 'sign_in' ? 'Sign in' : mode === 'sign_up' ? 'Create account' : 'Send reset link'}
          icon={mode === 'reset' ? 'mail-outline' : 'log-in-outline'}
          onPress={submit}
          disabled={!canSubmit}
        />
      </Card>
      <T muted size={12} style={{ marginTop: 12 }}>
        Sign in with Apple and Google are coming later.
      </T>
    </>
  );
}
