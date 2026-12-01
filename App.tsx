import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { createRound, evaluateGuess, letterCount, scoreAnswer } from './src/engine/wordEngine.js';
import { demoArrowwordEntries, generateArrowword } from './src/engine/crosswordEngine.js';
import { clearEntries, loadEntries, saveEntry, type JournalEntry } from './src/lib/storage';
import { isCloudConfigured, supabase } from './src/lib/supabase';

const C = {
  bg: '#F8F7F4',
  paper: '#FFFFFF',
  ink: '#171918',
  muted: '#6E716D',
  subtle: '#9B9E98',
  accent: '#1C3F37',
  accentSoft: '#EBF1EE',
  warm: '#B67B48',
  warmSoft: '#F6EDE5',
  line: '#EAE7E0',
  board: '#262B28',
  cellBlank: '#303633',
  cellClue: '#ECE7DC',
  cellSolved: '#E2EFE8',
  white: '#FFFFFF',
};

const FONT = Platform.select({
  web: '"Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  default: undefined,
});

const CARD_SHADOW = Platform.select({
  web: { boxShadow: '0 2px 10px rgba(23, 25, 24, 0.035)' } as any,
  ios: { shadowColor: '#171918', shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  android: { elevation: 1 },
});

type Tab = 'journal' | 'word' | 'crossword' | 'together' | 'profile';
type GameQuestion = {
  id: string;
  answer: string;
  clue: string;
  type: string;
  difficulty: string;
  memory: string;
  answerLetters: string[];
  revealed: number[];
  attempts: number;
  status: 'pending' | 'correct' | 'failed';
};
type GameState = {
  questions: GameQuestion[];
  index: number;
  mainLeft: number;
  answerLeft: number;
  answering: boolean;
  guess: string;
  started: boolean;
  finished: boolean;
  lastTickAt: number;
  questionStartedAt: number;
  score: number;
  correct: number;
  failed: number;
  currentStatus: 'pending' | 'correct' | 'failed';
  totalReveals: number;
};
type CrosswordState = ReturnType<typeof generateArrowword>;
type CrosswordEntry = NonNullable<CrosswordState>['entries'][number];

function formatDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value || 'Bugün';
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function showNotice(title: string, message: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function Button({ label, onPress, secondary = false, disabled = false, compact = false }: {
  label: string; onPress: () => void; secondary?: boolean; disabled?: boolean; compact?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        secondary && styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && !disabled && { opacity: 0.85, transform: [{ scale: 0.99 }] },
      ]}
    >
      <Text style={[styles.buttonText, compact && styles.buttonTextCompact, secondary && styles.buttonTextSecondary]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Tag({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'accent' | 'warm' | 'neutral' }) {
  const bg = tone === 'accent' ? C.accentSoft : tone === 'warm' ? C.warmSoft : '#F1EFEA';
  const color = tone === 'accent' ? C.accent : tone === 'warm' ? '#8E5A2E' : C.muted;
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Text style={[styles.tagText, { color }]}>{children}</Text>
    </View>
  );
}

function Field({
  label, value, onChangeText, placeholder, multiline = false, secureTextEntry = false,
  keyboardType, autoCapitalize, onSubmitEditing,
}: any) {
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={styles.fieldLabel}>{label}</Text>}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.subtle}
        multiline={multiline}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[styles.input, multiline && styles.multilineInput]}
        autoCapitalize={autoCapitalize ?? (keyboardType === 'email-address' ? 'none' : 'sentences')}
        onSubmitEditing={onSubmitEditing}
        returnKeyType={multiline ? 'default' : 'done'}
      />
    </View>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>('journal');
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState(new Date().toISOString().slice(0, 10));
  const [draftContent, setDraftContent] = useState('');
  const [draftVisibility, setDraftVisibility] = useState<'shared' | 'private'>('shared');
  const [saving, setSaving] = useState(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [game, setGame] = useState<GameState | null>(null);
  const [crossword, setCrossword] = useState<CrosswordState>(null);
  const [activeClue, setActiveClue] = useState<CrosswordEntry | null>(null);
  const [crosswordGuess, setCrosswordGuess] = useState('');
  const [solvedCrossword, setSolvedCrossword] = useState<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isCloud = isCloudConfigured;
  const userId = session?.user.id ?? 'local-user';

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (document.getElementById('iz-jakarta-font')) return;
    const link = document.createElement('link');
    link.id = 'iz-jakarta-font';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
    document.head.appendChild(link);
  }, []);

  const refreshEntries = useCallback(async () => {
    if (!isCloud) {
      const local = await loadEntries();
      const normalized = local.map((item: any) => ({
        ...item,
        body: item.body ?? item.content ?? '',
        happened_on: item.happened_on ?? item.entry_date ?? item.created_at?.slice(0, 10) ?? '',
        visibility: item.visibility === 'personal' ? 'private' : item.visibility,
      }));
      setEntries(normalized);
      return;
    }
    if (!supabase || !session) return;
    const { data, error } = await supabase
      .from('journal_entries')
      .select('id,title,body,happened_on,visibility,author_id,created_at')
      .order('happened_on', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) {
      showNotice('Kayıtlar yüklenemedi', error.message);
      return;
    }
    setEntries((data ?? []) as JournalEntry[]);
  }, [isCloud, session]);

  useEffect(() => {
    if (!isCloud || !supabase) {
      refreshEntries().finally(() => setBooting(false));
      return;
    }
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) {
        setSession(data.session);
        setBooting(false);
      }
    }).catch(() => setBooting(false));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setSpaceId(null);
        setEntries([]);
      }
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, [isCloud, refreshEntries]);

  useEffect(() => {
    if (!isCloud || !supabase || !session) return;
    let mounted = true;
    (async () => {
      const { data: memberRow, error: memberErr } = await supabase
        .from('shared_space_members')
        .select('space_id')
        .limit(1)
        .maybeSingle();

      if (memberErr) {
        showNotice('Ortak alan açılamadı', memberErr.message);
        return;
      }

      let resolvedId = memberRow?.space_id as string | undefined;
      if (!resolvedId) {
        const { data: createdId, error: createErr } = await supabase.rpc('create_shared_space');
        if (createErr) {
          showNotice('Ortak alan oluşturulamadı', createErr.message);
          return;
        }
        resolvedId = String(createdId);
      }

      if (mounted && resolvedId) {
        setSpaceId(resolvedId);
        await refreshEntries();
      }
    })();
    return () => { mounted = false; };
  }, [isCloud, session, refreshEntries]);

  useEffect(() => {
    if (!isCloud || !supabase || !session || !spaceId) return;
    const channel = supabase.channel(`journal-${spaceId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journal_entries', filter: `space_id=eq.${spaceId}` }, () => {
        refreshEntries();
      }).subscribe();
    return () => { supabase?.removeChannel(channel); };
  }, [isCloud, session, spaceId, refreshEntries]);

  useEffect(() => {
    if (!game || game.finished) return;
    timerRef.current = setInterval(() => {
      setGame((current) => {
        if (!current || current.finished) return current;
        const now = Date.now();
        const elapsed = Math.max(0, (now - current.lastTickAt) / 1000);
        const next = { ...current, lastTickAt: now };
        if (current.answering) {
          next.answerLeft = Math.max(0, current.answerLeft - elapsed);
          if (next.answerLeft <= 0) {
            next.answering = false;
            next.currentStatus = 'failed';
            next.failed += 1;
            next.guess = '';
          }
        } else {
          next.mainLeft = Math.max(0, current.mainLeft - elapsed);
          if (next.mainLeft <= 0) next.finished = true;
        }
        return next;
      });
    }, 350);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [game?.started, game?.finished]);

  const startTraining = () => {
    try {
      const questions = createRound() as GameQuestion[];
      setGame({
        questions, index: 0, mainLeft: 240, answerLeft: 30, answering: false,
        guess: '', started: true, finished: false, lastTickAt: Date.now(),
        questionStartedAt: Date.now(), score: 0, correct: 0, failed: 0,
        currentStatus: 'pending', totalReveals: 0,
      });
    } catch (error: any) {
      showNotice('Tur başlatılamadı', error.message);
    }
  };

  const saveMemory = async () => {
    if (!draftTitle.trim() || !draftContent.trim()) {
      showNotice('Eksik bilgi', 'Başlık ve metni doldur.');
      return;
    }
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(draftDate.trim())
      ? draftDate.trim()
      : new Date().toISOString().slice(0, 10);

    setSaving(true);
    try {
      const item: JournalEntry = {
        id: `entry-${Date.now()}`,
        title: draftTitle.trim(),
        body: draftContent.trim(),
        happened_on: cleanDate,
        visibility: draftVisibility,
        author_id: userId,
        author_name: !isCloud ? 'Sen' : (session?.user.email ?? 'Sen'),
        created_at: new Date().toISOString(),
      };
      if (!isCloud) {
        const next = await saveEntry(item);
        setEntries(next);
      } else {
        if (!supabase || !spaceId) throw new Error('Ortak alan henüz hazır değil.');
        const { data, error } = await supabase.from('journal_entries').insert({
          space_id: spaceId,
          author_id: userId,
          title: item.title,
          body: item.body,
          happened_on: item.happened_on,
          visibility: item.visibility,
        }).select('id,title,body,happened_on,visibility,author_id,created_at').single();
        if (error) throw error;
        setEntries((prev) => [data as JournalEntry, ...prev]);
      }
      setDraftTitle('');
      setDraftContent('');
      setDraftDate(cleanDate);
      setComposerOpen(false);
    } catch (error: any) {
      showNotice('Kaydedilemedi', error.message ?? 'Bir hata oluştu.');
    } finally { setSaving(false); }
  };

  const submitAuth = async () => {
    if (!supabase) return;
    if (!authEmail.trim() || authPassword.length < 8) {
      showNotice('Giriş', 'Geçerli bir e-posta ve en az 8 karakterli parola gir.');
      return;
    }
    setAuthBusy(true);
    try {
      const response = authMode === 'signup'
        ? await supabase.auth.signUp({ email: authEmail.trim(), password: authPassword })
        : await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword });
      if (response.error) throw response.error;
      if (authMode === 'signup' && !response.data.session) {
        showNotice('Doğrulama', 'E-postana gönderilen bağlantıyı onayla.');
      }
    } catch (error: any) { showNotice('Giriş başarısız', error.message); }
    finally { setAuthBusy(false); }
  };

  const createInvite = async () => {
    if (!supabase || !spaceId) return;
    setInviteBusy(true);
    try {
      const { data, error } = await supabase
        .from('shared_spaces')
        .select('invite_code')
        .eq('id', spaceId)
        .single();
      if (error) throw error;
      setInviteCode(String(data.invite_code));
    } catch (error: any) { showNotice('Kod alınamadı', error.message); }
    finally { setInviteBusy(false); }
  };

  const joinInvite = async () => {
    if (!supabase || !joinCode.trim()) return;
    setInviteBusy(true);
    try {
      const { data, error } = await supabase.rpc('join_shared_space', { code: joinCode.trim().toUpperCase() });
      if (error) throw error;
      setSpaceId(String(data));
      setJoinCode('');
      await refreshEntries();
      showNotice('Katıldın', 'Ortak alan bağlandı.');
    } catch (error: any) { showNotice('Katılınamadı', error.message); }
    finally { setInviteBusy(false); }
  };

  const doReveal = () => {
    setGame((current) => {
      if (!current || current.finished || current.answering || current.currentStatus !== 'pending') return current;
      const q = current.questions[current.index];
      const available = q.answerLetters.map((_, i) => i).filter((i) => !q.revealed.includes(i));
      if (available.length <= 1) return current;
      const index = available[Math.floor(Math.random() * available.length)];
      const questions = [...current.questions];
      questions[current.index] = { ...q, revealed: [...q.revealed, index] };
      return { ...current, questions, totalReveals: current.totalReveals + 1 };
    });
  };

  const beginAnswer = () => setGame((g) => g ? ({ ...g, answering: true, answerLeft: 30, guess: '', lastTickAt: Date.now() }) : g);

  const submitGuess = () => {
    setGame((current) => {
      if (!current || !current.answering || current.currentStatus !== 'pending' || !current.guess.trim()) return current;
      const q = current.questions[current.index];
      if (evaluateGuess(current.guess, q.answer)) {
        const elapsed = Math.max(0, (Date.now() - current.questionStartedAt) / 1000);
        const points = scoreAnswer({ answer: q.answer, revealedCount: q.revealed.length, elapsedSeconds: elapsed });
        const questions = [...current.questions];
        questions[current.index] = { ...q, status: 'correct' };
        return { ...current, questions, answering: false, currentStatus: 'correct', score: current.score + points.total, correct: current.correct + 1, guess: '' };
      }
      const attempts = q.attempts + 1;
      const questions = [...current.questions];
      questions[current.index] = { ...q, attempts };
      if (attempts >= 3) {
        questions[current.index] = { ...questions[current.index], status: 'failed' };
        return { ...current, questions, answering: false, currentStatus: 'failed', failed: current.failed + 1, guess: '' };
      }
      return { ...current, questions, guess: '' };
    });
  };

  const nextQuestion = () => {
    setGame((current) => {
      if (!current) return current;
      if (current.index >= current.questions.length - 1) return { ...current, finished: true, answering: false };
      return {
        ...current,
        index: current.index + 1,
        answering: false,
        answerLeft: 30,
        currentStatus: 'pending',
        guess: '',
        lastTickAt: Date.now(),
        questionStartedAt: Date.now(),
      };
    });
  };

  const regenerateCrossword = useCallback(() => {
    setCrossword(generateArrowword(demoArrowwordEntries(), 15, 100));
    setSolvedCrossword([]);
    setActiveClue(null);
    setCrosswordGuess('');
  }, []);

  useEffect(() => {
    if (tab === 'crossword' && !crossword) {
      regenerateCrossword();
    }
  }, [tab, crossword, regenerateCrossword]);

  const submitCrosswordGuess = () => {
    if (!activeClue || !crosswordGuess.trim()) return;
    if (evaluateGuess(crosswordGuess, activeClue.answer)) {
      setSolvedCrossword((prev) => prev.includes(activeClue.id) ? prev : [...prev, activeClue.id]);
      setActiveClue(null);
      setCrosswordGuess('');
    } else {
      showNotice('Eşleşmedi', 'Harfleri ve yönü kontrol et.');
    }
  };

  const handleClearLocal = async () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm('Bu cihazdaki kayıtlar silinsin mi?')) {
        await clearEntries();
        setEntries([]);
      }
      return;
    }
    Alert.alert('Kayıtları temizle', 'Bu cihazdaki kayıtlar silinsin mi?', [
      { text: 'Vazgeç', style: 'cancel' },
      { text: 'Sil', style: 'destructive', onPress: async () => { await clearEntries(); setEntries([]); } },
    ]);
  };

  if (booting) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={C.accent} size="large" />
      </View>
    );
  }

  if (isCloud && !session) {
    return (
      <View style={styles.webShell}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
          <ScrollView contentContainerStyle={styles.authPage} keyboardShouldPersistTaps="handled">
            <View style={styles.logoMark}><Text style={styles.logoMarkText}>İZ</Text></View>
            <Text style={styles.brandTitle}>Birlikte Birikenler</Text>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{authMode === 'signin' ? 'Giriş yap' : 'Hesap oluştur'}</Text>
              <Field label="E-posta" value={authEmail} onChangeText={setAuthEmail} placeholder="ornek@email.com" keyboardType="email-address" />
              <Field label="Parola" value={authPassword} onChangeText={setAuthPassword} placeholder="En az 8 karakter" secureTextEntry onSubmitEditing={submitAuth} />
              <Button label={authBusy ? 'Bekle…' : authMode === 'signin' ? 'Giriş yap' : 'Kayıt ol'} onPress={submitAuth} disabled={authBusy} />
              <Pressable onPress={() => setAuthMode(authMode === 'signin' ? 'signup' : 'signin')} style={{ paddingTop: 6 }}>
                <Text style={styles.linkText}>{authMode === 'signin' ? 'Hesabın yok mu? Kayıt ol' : 'Zaten hesabın var mı? Giriş yap'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    );
  }

  const currentQuestion = game?.questions[game.index];
  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: 'journal', label: 'Anılar', icon: '◫' },
    { key: 'word', label: 'Kelime', icon: '◈' },
    { key: 'crossword', label: 'Çengel', icon: '⊞' },
    { key: 'together', label: 'Ortak', icon: '◎' },
    { key: 'profile', label: 'Profil', icon: '○' },
  ];

  const renderJournal = () => (
    <ScrollView contentContainerStyle={styles.pageContent}>
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>Anılar</Text>
          <Text style={styles.pageSub}>{entries.length} kayıt</Text>
        </View>
        <Button label="+ Yeni" compact onPress={() => setComposerOpen(true)} />
      </View>

      {entries.length === 0 ? (
        <View style={[styles.card, styles.emptyCard]}>
          <Text style={styles.emptyTitle}>Henüz anı yok</Text>
          <Text style={styles.muted}>İlk kaydını ekleyerek başlayabilirsin.</Text>
          <Button label="Anı ekle" secondary onPress={() => setComposerOpen(true)} />
        </View>
      ) : entries.map((entry) => (
        <View key={entry.id} style={styles.card}>
          <View style={styles.cardTopRow}>
            <Text style={styles.metaDate}>{formatDate(entry.happened_on)}</Text>
            <Tag tone={entry.visibility === 'shared' ? 'accent' : 'neutral'}>
              {entry.visibility === 'shared' ? 'Ortak' : 'Özel'}
            </Tag>
          </View>
          <Text style={styles.memoryTitle}>{entry.title}</Text>
          <Text style={styles.memoryBody}>{entry.body}</Text>
          <View style={styles.memoryFooter}>
            <Text style={styles.metaAuthor}>{entry.author_name ?? (entry.author_id === userId ? 'Sen' : 'Ortak')}</Text>
            <Text style={styles.metaTime}>{new Date(entry.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );

  const renderWordGame = () => (
    <ScrollView contentContainerStyle={styles.pageContent}>
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>Kelime</Text>
          <Text style={styles.pageSub}>14 soru · 240 sn</Text>
        </View>
        {game && !game.finished && <Tag tone="warm">{game.score.toLocaleString('tr-TR')} p</Tag>}
      </View>

      {!game || game.finished ? (
        <>
          {game?.finished && (
            <View style={styles.accentCard}>
              <Text style={styles.accentKicker}>Tur Bitti</Text>
              <Text style={styles.resultScore}>{game.score.toLocaleString('tr-TR')} puan</Text>
              <Text style={styles.accentSub}>{game.correct} doğru · {game.failed} pas · {game.totalReveals} harf</Text>
              <Button label="Tekrar oyna" onPress={startTraining} />
            </View>
          )}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Klasik Tur</Text>
            <Text style={styles.muted}>4–10 harf arası ikişer kelime. Harf açmak 100 puan düşürür, cevaplama süresi 30 sn.</Text>
            <Button label="Başla" onPress={startTraining} />
          </View>
        </>
      ) : currentQuestion ? (
        <View style={styles.card}>
          <View style={styles.cardTopRow}>
            <Tag tone="accent">{game.index + 1} / 14</Tag>
            <Text style={styles.timerText}>{Math.ceil(game.answering ? game.answerLeft : game.mainLeft)} sn</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${((game.index + (game.currentStatus !== 'pending' ? 1 : 0)) / 14) * 100}%` }]} />
          </View>
          <Text style={styles.questionLength}>{letterCount(currentQuestion.answer)} harf</Text>
          <Text style={styles.questionClue}>{currentQuestion.clue}</Text>
          <View style={styles.letterRow}>
            {currentQuestion.answerLetters.map((letter, index) => (
              <View key={`${currentQuestion.id}-${index}`} style={styles.letterTile}>
                <Text style={styles.letterText}>
                  {currentQuestion.revealed.includes(index) || game.currentStatus !== 'pending' ? letter : ''}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.rowGap}>
            <View style={{ flex: 1 }}>
              <Button
                label="Harf aç"
                onPress={doReveal}
                secondary
                disabled={currentQuestion.revealed.length >= currentQuestion.answerLetters.length - 1 || game.answering || game.currentStatus !== 'pending'}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Cevapla"
                onPress={beginAnswer}
                disabled={game.answering || game.currentStatus !== 'pending'}
              />
            </View>
          </View>
          <Text style={styles.hintCenter}>Açılan: {currentQuestion.revealed.length} · Deneme: {currentQuestion.attempts}/3</Text>

          {game.answering && (
            <View style={styles.dividerTop}>
              <Field
                label="Cevabın"
                value={game.guess}
                onChangeText={(guess: string) => setGame((g) => g ? ({ ...g, guess }) : g)}
                placeholder="Kelimeyi yaz…"
                autoCapitalize="characters"
                onSubmitEditing={submitGuess}
              />
              <Button label="Gönder" onPress={submitGuess} disabled={!game.guess.trim()} />
            </View>
          )}

          {game.currentStatus === 'correct' && (
            <View style={styles.feedbackGood}>
              <Text style={styles.feedbackTitle}>Doğru · {currentQuestion.answer}</Text>
              <Button label={game.index === 13 ? 'Sonuç' : 'Sonraki'} onPress={nextQuestion} />
            </View>
          )}
          {game.currentStatus === 'failed' && (
            <View style={styles.feedbackBad}>
              <Text style={[styles.feedbackTitle, { color: '#9D3B30' }]}>Cevap · {currentQuestion.answer}</Text>
              <Button label={game.index === 13 ? 'Sonuç' : 'Sonraki'} onPress={nextQuestion} />
            </View>
          )}
        </View>
      ) : null}
    </ScrollView>
  );

  const renderCrossword = () => (
    <ScrollView contentContainerStyle={styles.pageContent}>
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>Çengel</Text>
          <Text style={styles.pageSub}>{crossword ? `${solvedCrossword.length} / ${crossword.entries.length} çözüldü` : 'Hazırlanıyor'}</Text>
        </View>
        <Button label="Yenile" compact secondary onPress={regenerateCrossword} />
      </View>

      <View style={styles.crosswordWrap}>
        {crossword ? (
          <View style={styles.gridWrap}>
            {crossword.grid.map((row: any[], r: number) => (
              <View key={`r-${r}`} style={styles.gridRow}>
                {row.map((cell, c) => {
                  const clueEntry = cell?.kind === 'clue' ? crossword.entries.find((e) => e.id === cell.id) : null;
                  const letterSolved = cell?.kind === 'letter' && cell.entryIds?.some((id: string) => solvedCrossword.includes(id));
                  const clueSolved = clueEntry && solvedCrossword.includes(clueEntry.id);
                  const onCellPress = () => {
                    if (clueEntry) {
                      setActiveClue(clueEntry);
                      setCrosswordGuess('');
                    } else if (cell?.kind === 'letter' && cell.entryIds?.length) {
                      const targetId = cell.entryIds.find((id: string) => !solvedCrossword.includes(id)) ?? cell.entryIds[0];
                      const found = crossword.entries.find((e) => e.id === targetId) ?? null;
                      if (found) {
                        setActiveClue(found);
                        setCrosswordGuess('');
                      }
                    }
                  };
                  return (
                    <Pressable
                      key={`${r}-${c}`}
                      onPress={onCellPress}
                      style={[
                        styles.gridCell,
                        cell?.kind === 'letter' && styles.gridLetter,
                        cell?.kind === 'clue' && styles.gridClue,
                        !cell && styles.gridBlank,
                        (clueSolved || letterSolved) && styles.gridSolved,
                      ]}
                    >
                      <Text style={[styles.gridCellText, cell?.kind === 'clue' && styles.gridClueText]}>
                        {cell?.kind === 'letter' ? (letterSolved ? cell.char : '') : cell?.kind === 'clue' ? (cell.direction === 'across' ? '→' : '↓') : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        ) : (
          <View style={{ padding: 28, alignItems: 'center' }}>
            <ActivityIndicator color={C.accent} />
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>İpuçları</Text>
        {crossword?.entries.map((entry) => (
          <Pressable key={entry.id} onPress={() => (setActiveClue(entry), setCrosswordGuess(''))} style={styles.clueListRow}>
            <View style={styles.clueArrow}>
              <Text style={styles.clueArrowText}>{entry.direction === 'across' ? '→' : '↓'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.clueRowText}>{entry.clue}</Text>
              <Text style={styles.clueMeta}>{letterCount(entry.answer)} harf</Text>
            </View>
            <Text style={styles.clueDone}>{solvedCrossword.includes(entry.id) ? '✓' : '›'}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );

  const renderTogether = () => (
    <ScrollView contentContainerStyle={styles.pageContent}>
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>Ortak Alan</Text>
          <Text style={styles.pageSub}>{isCloud ? 'Bulut bağlantısı açık' : 'Yalnızca bu cihazda'}</Text>
        </View>
      </View>

      <View style={styles.accentCard}>
        <Text style={styles.accentTitle}>Davet Kodu</Text>
        <Text style={styles.accentSub}>
          {isCloud ? 'Kodu paylaşarak ikinci kişiyi alanına ekle.' : 'Eş zamanlı kullanım için Supabase bağlantısı gerekir.'}
        </Text>
        <Button label={inviteBusy ? 'Bekle…' : 'Kodu göster'} onPress={createInvite} disabled={inviteBusy || !isCloud} />
        {!!inviteCode && (
          <View style={styles.inviteBox}>
            <Text style={styles.inviteValue}>{inviteCode}</Text>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Koda Katıl</Text>
        <Field label="" value={joinCode} onChangeText={setJoinCode} placeholder="Davet kodu" autoCapitalize="characters" />
        <Button label="Katıl" onPress={joinInvite} secondary disabled={!isCloud || inviteBusy || !joinCode.trim()} />
      </View>
    </ScrollView>
  );

  const renderProfile = () => (
    <ScrollView contentContainerStyle={styles.pageContent}>
      <View style={styles.pageHeaderRow}>
        <View>
          <Text style={styles.pageTitle}>Profil</Text>
          <Text style={styles.pageSub}>Hesap ve veriler</Text>
        </View>
      </View>

      <View style={[styles.card, { alignItems: 'center', paddingVertical: 26 }]}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {!isCloud ? 'İZ' : (session?.user.email?.[0] ?? 'İ').toLocaleUpperCase('tr-TR')}
          </Text>
        </View>
        <Text style={styles.cardTitle}>{!isCloud ? 'Yerel kayıt' : session?.user.email}</Text>
        <Text style={styles.muted}>{entries.length} kayıt saklanıyor</Text>
      </View>

      {isCloud ? (
        <Button label="Çıkış yap" secondary onPress={() => supabase?.auth.signOut()} />
      ) : (
        <Button label="Kayıtları temizle" secondary onPress={handleClearLocal} />
      )}

      <Text style={styles.versionNote}>İZ · Birlikte Birikenler · 0.1.0</Text>
    </ScrollView>
  );

  return (
    <View style={styles.webShell}>
      <View style={styles.root}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <View style={styles.smallLogo}><Text style={styles.smallLogoText}>İZ</Text></View>
            <Text style={styles.brandTitleSmall}>Birlikte Birikenler</Text>
          </View>
        </View>

        <View style={{ flex: 1 }}>
          {tab === 'journal' && renderJournal()}
          {tab === 'word' && renderWordGame()}
          {tab === 'crossword' && renderCrossword()}
          {tab === 'together' && renderTogether()}
          {tab === 'profile' && renderProfile()}
        </View>

        <View style={styles.tabBar}>
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <Pressable key={item.key} onPress={() => setTab(item.key)} style={styles.tabItem}>
                <Text style={[styles.tabIcon, active && styles.tabIconActive]}>{item.icon}</Text>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Modal visible={composerOpen} animationType="slide" transparent onRequestClose={() => setComposerOpen(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalShade}>
            <View style={styles.modalCard}>
              <View style={styles.modalGrabber} />
              <View style={styles.modalHeading}>
                <Text style={styles.cardTitle}>Yeni Anı</Text>
                <Pressable onPress={() => setComposerOpen(false)}><Text style={styles.closeIcon}>×</Text></Pressable>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 6 }}>
                <Field label="Başlık" value={draftTitle} onChangeText={setDraftTitle} placeholder="Kısa bir başlık" />
                <Field label="Tarih" value={draftDate} onChangeText={setDraftDate} placeholder="2026-12-01" />
                <Field label="Anı" value={draftContent} onChangeText={setDraftContent} placeholder="O günden kalanlar…" multiline />
                <View style={styles.rowGap}>
                  <Pressable onPress={() => setDraftVisibility('shared')} style={[styles.visBtn, draftVisibility === 'shared' && styles.visSelected]}>
                    <Text style={[styles.visText, draftVisibility === 'shared' && styles.visTextSelected]}>Ortak</Text>
                  </Pressable>
                  <Pressable onPress={() => setDraftVisibility('private')} style={[styles.visBtn, draftVisibility === 'private' && styles.visSelected]}>
                    <Text style={[styles.visText, draftVisibility === 'private' && styles.visTextSelected]}>Özel</Text>
                  </Pressable>
                </View>
                <Button label={saving ? 'Kaydediliyor…' : 'Kaydet'} onPress={saveMemory} disabled={saving} />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        <Modal visible={!!activeClue} animationType="fade" transparent onRequestClose={() => setActiveClue(null)}>
          <View style={[styles.modalShade, { justifyContent: 'center' }]}>
            <View style={styles.clueModal}>
              <Text style={styles.metaDate}>
                {activeClue?.direction === 'across' ? 'YATAY →' : 'DİKEY ↓'} · {activeClue ? letterCount(activeClue.answer) : 0} HARF
              </Text>
              <Text style={styles.clueQuestion}>{activeClue?.clue}</Text>
              <Field
                label=""
                value={crosswordGuess}
                onChangeText={setCrosswordGuess}
                placeholder="Cevabı yaz…"
                autoCapitalize="characters"
                onSubmitEditing={submitCrosswordGuess}
              />
              <Button label="Kontrol et" onPress={submitCrosswordGuess} disabled={!crosswordGuess.trim()} />
              <Button label="Kapat" onPress={() => setActiveClue(null)} secondary />
            </View>
          </View>
        </Modal>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  webShell: { flex: 1, backgroundColor: C.bg, alignItems: 'center' },
  root: { flex: 1, width: '100%', maxWidth: 480, backgroundColor: C.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  topBar: {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 50 : 18,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderColor: C.line,
    backgroundColor: C.bg,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  smallLogo: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  smallLogoText: { color: C.white, fontSize: 13, fontWeight: '800', letterSpacing: -0.5, fontFamily: FONT },
  brandTitleSmall: { color: C.ink, fontSize: 15, fontWeight: '700', letterSpacing: -0.3, fontFamily: FONT },

  pageContent: { padding: 20, paddingBottom: 32, gap: 14 },
  pageHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  pageTitle: { color: C.ink, fontSize: 26, fontWeight: '700', letterSpacing: -0.6, fontFamily: FONT },
  pageSub: { color: C.muted, fontSize: 13, marginTop: 2, fontFamily: FONT },

  card: {
    backgroundColor: C.paper,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line,
    padding: 18,
    gap: 10,
    ...CARD_SHADOW,
  },
  cardTitle: { color: C.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.3, fontFamily: FONT },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },

  accentCard: { backgroundColor: C.accent, borderRadius: 20, padding: 20, gap: 10, ...CARD_SHADOW },
  accentKicker: { color: '#B8CEC6', fontSize: 12, fontWeight: '600', fontFamily: FONT },
  accentTitle: { color: C.white, fontSize: 19, fontWeight: '700', letterSpacing: -0.3, fontFamily: FONT },
  accentSub: { color: '#DCE7E2', fontSize: 13, lineHeight: 19, fontFamily: FONT },
  resultScore: { color: C.white, fontSize: 32, fontWeight: '800', letterSpacing: -0.8, fontFamily: FONT },

  emptyCard: { alignItems: 'center', paddingVertical: 32, gap: 10 },
  emptyTitle: { color: C.ink, fontSize: 16, fontWeight: '700', fontFamily: FONT },
  muted: { color: C.muted, fontSize: 13, lineHeight: 19, fontFamily: FONT },

  metaDate: { color: C.muted, fontSize: 12, fontWeight: '600', fontFamily: FONT },
  memoryTitle: { color: C.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.25, fontFamily: FONT },
  memoryBody: { color: '#3F4441', fontSize: 14, lineHeight: 21, fontFamily: FONT },
  memoryFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderColor: '#F2EFE9',
    paddingTop: 10,
    marginTop: 2,
  },
  metaAuthor: { color: C.accent, fontSize: 12, fontWeight: '600', fontFamily: FONT },
  metaTime: { color: C.subtle, fontSize: 12, fontFamily: FONT },

  button: {
    backgroundColor: C.accent,
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  buttonCompact: { paddingVertical: 9, paddingHorizontal: 14, minHeight: 38, borderRadius: 10 },
  buttonSecondary: { backgroundColor: C.paper, borderWidth: 1, borderColor: C.line },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: C.white, fontSize: 14, fontWeight: '600', fontFamily: FONT },
  buttonTextCompact: { fontSize: 13 },
  buttonTextSecondary: { color: C.ink },

  tag: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4 },
  tagText: { fontSize: 11, fontWeight: '600', fontFamily: FONT },

  timerText: { color: C.accent, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: FONT },
  progressTrack: { height: 4, backgroundColor: '#EFECE6', borderRadius: 4, overflow: 'hidden' },
  progressFill: { backgroundColor: C.warm, height: 4, borderRadius: 4 },
  questionLength: { color: C.warm, fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 4, fontFamily: FONT },
  questionClue: { color: C.ink, fontSize: 19, lineHeight: 27, fontWeight: '600', textAlign: 'center', minHeight: 68, fontFamily: FONT },
  letterRow: { flexDirection: 'row', gap: 6, justifyContent: 'center', flexWrap: 'wrap', marginVertical: 4 },
  letterTile: {
    width: 32,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: '#FAF9F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterText: { color: C.accent, fontWeight: '700', fontSize: 18, fontFamily: FONT },
  rowGap: { flexDirection: 'row', gap: 10 },
  hintCenter: { textAlign: 'center', color: C.subtle, fontSize: 12, fontFamily: FONT },
  dividerTop: { borderTopWidth: 1, borderColor: C.line, paddingTop: 12, gap: 10 },
  feedbackGood: { backgroundColor: C.accentSoft, borderRadius: 12, padding: 14, gap: 10 },
  feedbackBad: { backgroundColor: '#F7ECEA', borderRadius: 12, padding: 14, gap: 10 },
  feedbackTitle: { fontWeight: '700', color: C.accent, fontSize: 14, fontFamily: FONT },

  crosswordWrap: { backgroundColor: C.paper, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 10, ...CARD_SHADOW },
  gridWrap: { backgroundColor: C.board, padding: 2, borderRadius: 10, aspectRatio: 1, gap: 1.5 },
  gridRow: { flex: 1, flexDirection: 'row', gap: 1.5 },
  gridCell: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 2 },
  gridLetter: { backgroundColor: '#FAF9F6' },
  gridClue: { backgroundColor: C.cellClue },
  gridBlank: { backgroundColor: C.cellBlank },
  gridSolved: { backgroundColor: C.cellSolved },
  gridCellText: { color: C.ink, fontSize: 10, fontWeight: '700', fontFamily: FONT },
  gridClueText: { color: C.accent, fontSize: 12 },

  clueListRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: '#F3F1EC' },
  clueArrow: { width: 28, height: 28, borderRadius: 8, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  clueArrowText: { color: C.accent, fontSize: 14, fontWeight: '700' },
  clueRowText: { color: C.ink, fontSize: 14, lineHeight: 20, fontFamily: FONT },
  clueMeta: { color: C.subtle, fontSize: 11, marginTop: 2, fontFamily: FONT },
  clueDone: { color: C.accent, fontSize: 16, fontWeight: '700' },

  inviteBox: { backgroundColor: '#132D27', borderRadius: 12, padding: 14, alignItems: 'center' },
  inviteValue: { color: C.white, fontSize: 22, fontWeight: '700', letterSpacing: 3, fontFamily: FONT },

  avatar: { width: 60, height: 60, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  avatarText: { color: C.white, fontSize: 22, fontWeight: '700', fontFamily: FONT },
  versionNote: { textAlign: 'center', color: C.subtle, fontSize: 12, marginTop: 8, fontFamily: FONT },

  tabBar: {
    height: 64,
    borderTopWidth: 1,
    borderTopColor: C.line,
    backgroundColor: C.paper,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingBottom: Platform.OS === 'ios' ? 8 : 4,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabIcon: { color: C.subtle, fontSize: 17 },
  tabIconActive: { color: C.accent },
  tabLabel: { color: C.subtle, fontSize: 11, fontWeight: '500', fontFamily: FONT },
  tabLabelActive: { color: C.accent, fontWeight: '700' },

  modalShade: { flex: 1, backgroundColor: 'rgba(23,25,24,0.38)', justifyContent: 'flex-end', alignItems: 'center' },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: C.paper,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    maxHeight: '90%',
    gap: 12,
  },
  modalGrabber: { width: 38, height: 4, backgroundColor: '#DCD9D0', borderRadius: 4, alignSelf: 'center', marginBottom: 4 },
  modalHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  closeIcon: { color: C.muted, fontSize: 26, paddingHorizontal: 6 },
  fieldLabel: { color: C.ink, fontSize: 12, fontWeight: '600', fontFamily: FONT },
  input: {
    backgroundColor: '#FAF9F6',
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: C.ink,
    fontSize: 14,
    minHeight: 46,
    fontFamily: FONT,
  },
  multilineInput: { minHeight: 130, paddingTop: 12 },
  visBtn: { flex: 1, borderRadius: 10, paddingVertical: 11, alignItems: 'center', backgroundColor: '#FAF9F6', borderWidth: 1, borderColor: C.line },
  visSelected: { backgroundColor: C.accentSoft, borderColor: C.accent },
  visText: { color: C.muted, fontSize: 13, fontWeight: '600', fontFamily: FONT },
  visTextSelected: { color: C.accent },
  clueModal: { width: '90%', maxWidth: 420, backgroundColor: C.paper, borderRadius: 20, padding: 20, gap: 12, ...CARD_SHADOW },
  clueQuestion: { color: C.ink, fontSize: 19, lineHeight: 26, fontWeight: '700', fontFamily: FONT },

  authPage: { flexGrow: 1, backgroundColor: C.bg, padding: 24, justifyContent: 'center', gap: 14 },
  logoMark: { width: 56, height: 56, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  logoMarkText: { color: C.white, fontSize: 22, fontWeight: '800', fontFamily: FONT },
  brandTitle: { color: C.ink, fontSize: 24, fontWeight: '700', textAlign: 'center', letterSpacing: -0.5, fontFamily: FONT },
  linkText: { color: C.accent, fontSize: 13, fontWeight: '600', textAlign: 'center', fontFamily: FONT },
});
