import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

type Tab = 'reminders' | 'timer' | 'shopping';

type Reminder = {
  id: string;
  title: string;
  dueAt: number;
  notificationId?: string;
  completed: boolean;
};

type ShoppingItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
  bought: boolean;
};

const STORAGE = {
  reminders: '@helper/reminders',
  shopping: '@helper/shopping',
  budget: '@helper/budget',
  timer: '@helper/timer',
};

const COLORS = {
  background: '#F5F6FA',
  card: '#FFFFFF',
  ink: '#172033',
  muted: '#73809A',
  blue: '#4F6BED',
  blueSoft: '#E9EDFF',
  green: '#1F9D72',
  greenSoft: '#DFF6ED',
  red: '#DD5264',
  redSoft: '#FDE8EC',
  border: '#E5E8F0',
  amber: '#F2A93B',
};

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const formatMoney = (value: number) =>
  new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 2,
  }).format(value);

const formatDate = (timestamp: number) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));

const formatDuration = (seconds: number) => {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return hours > 0
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

async function loadJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const value = await AsyncStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function requestNotificationPermission() {
  if (Platform.OS === 'web') return true;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Напоминания',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const current = await Notifications.getPermissionsAsync();
  if (current.status === 'granted') return true;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === 'granted';
}

async function scheduleLocalNotification(title: string, dueAt: number) {
  if (Platform.OS === 'web') return undefined;

  const permitted = await requestNotificationPermission();
  if (!permitted) {
    throw new Error('Разрешение на уведомления не выдано');
  }

  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Напоминание',
      body: title,
      sound: 'default',
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(dueAt),
      ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
    },
  });
}

export default function App() {
  const [tab, setTab] = useState<Tab>('reminders');

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.app}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>ЛИЧНЫЙ ОРГАНАЙЗЕР</Text>
          <Text style={styles.title}>Мой помощник</Text>
        </View>

        <View style={styles.content}>
          {tab === 'reminders' && <RemindersScreen />}
          {tab === 'timer' && <TimerScreen />}
          {tab === 'shopping' && <ShoppingScreen />}
        </View>

        <View style={styles.tabBar}>
          <TabButton
            active={tab === 'reminders'}
            icon="◷"
            label="Напоминания"
            onPress={() => setTab('reminders')}
          />
          <TabButton
            active={tab === 'timer'}
            icon="◴"
            label="Таймер"
            onPress={() => setTab('timer')}
          />
          <TabButton
            active={tab === 'shopping'}
            icon="▣"
            label="Покупки"
            onPress={() => setTab('shopping')}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

function TabButton({
  active,
  icon,
  label,
  onPress,
}: {
  active: boolean;
  icon: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.tabButton} onPress={onPress}>
      <Text style={[styles.tabIcon, active && styles.tabActive]}>{icon}</Text>
      <Text style={[styles.tabLabel, active && styles.tabActive]}>{label}</Text>
    </Pressable>
  );
}

function RemindersScreen() {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [title, setTitle] = useState('');
  const [delayMinutes, setDelayMinutes] = useState('30');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadJson<Reminder[]>(STORAGE.reminders, []).then((items) => {
      setReminders(items);
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (ready) {
      AsyncStorage.setItem(STORAGE.reminders, JSON.stringify(reminders));
    }
  }, [ready, reminders]);

  const addReminder = async () => {
    const cleanTitle = title.trim();
    const minutes = Number(delayMinutes.replace(',', '.'));

    if (!cleanTitle) {
      Alert.alert('Добавьте название', 'Напишите, о чём нужно напомнить.');
      return;
    }
    if (!Number.isFinite(minutes) || minutes <= 0) {
      Alert.alert('Проверьте время', 'Количество минут должно быть больше нуля.');
      return;
    }

    const dueAt = Date.now() + minutes * 60_000;
    try {
      const notificationId = await scheduleLocalNotification(cleanTitle, dueAt);
      setReminders((current) => [
        {
          id: uid(),
          title: cleanTitle,
          dueAt,
          notificationId,
          completed: false,
        },
        ...current,
      ]);
      setTitle('');
    } catch {
      Alert.alert(
        'Уведомления выключены',
        'Разрешите уведомления в настройках iPhone и попробуйте снова.',
      );
    }
  };

  const toggleReminder = async (id: string) => {
    const item = reminders.find((reminder) => reminder.id === id);
    if (!item) return;

    let notificationId = item.notificationId;
    const completed = !item.completed;

    if (completed && notificationId) {
      await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
      notificationId = undefined;
    } else if (!completed && item.dueAt > Date.now()) {
      notificationId = await scheduleLocalNotification(item.title, item.dueAt).catch(
        () => undefined,
      );
    }

    setReminders((current) =>
      current.map((reminder) =>
        reminder.id === id ? { ...reminder, completed, notificationId } : reminder,
      ),
    );
  };

  const removeReminder = async (item: Reminder) => {
    if (item.notificationId) {
      await Notifications.cancelScheduledNotificationAsync(item.notificationId).catch(() => {});
    }
    setReminders((current) => current.filter((reminder) => reminder.id !== item.id));
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <SectionHeading
          title="Напоминания"
          subtitle="Не держите важное в голове"
        />

        <View style={styles.card}>
          <Text style={styles.fieldLabel}>О чём напомнить?</Text>
          <TextInput
            style={styles.input}
            value={title}
            onChangeText={setTitle}
            placeholder="Например, позвонить врачу"
            placeholderTextColor="#9BA4B7"
            returnKeyType="done"
          />

          <Text style={styles.fieldLabel}>Через сколько минут?</Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.grow]}
              value={delayMinutes}
              onChangeText={setDelayMinutes}
              keyboardType="decimal-pad"
              placeholder="30"
              placeholderTextColor="#9BA4B7"
            />
            <Pressable style={styles.primaryButton} onPress={addReminder}>
              <Text style={styles.primaryButtonText}>Добавить</Text>
            </Pressable>
          </View>

          <View style={styles.chipRow}>
            {[5, 15, 30, 60, 120].map((minutes) => (
              <Pressable
                key={minutes}
                style={[
                  styles.chip,
                  delayMinutes === String(minutes) && styles.chipActive,
                ]}
                onPress={() => setDelayMinutes(String(minutes))}
              >
                <Text
                  style={[
                    styles.chipText,
                    delayMinutes === String(minutes) && styles.chipTextActive,
                  ]}
                >
                  {minutes < 60 ? `${minutes} мин` : `${minutes / 60} ч`}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Text style={styles.listCaption}>
          {reminders.length ? `Все напоминания · ${reminders.length}` : 'Пока ничего нет'}
        </Text>

        {reminders
          .slice()
          .sort((a, b) => Number(a.completed) - Number(b.completed) || a.dueAt - b.dueAt)
          .map((item) => (
            <View key={item.id} style={[styles.listCard, item.completed && styles.completedCard]}>
              <Pressable
                style={[styles.check, item.completed && styles.checkActive]}
                onPress={() => toggleReminder(item.id)}
              >
                <Text style={styles.checkMark}>{item.completed ? '✓' : ''}</Text>
              </Pressable>
              <View style={styles.grow}>
                <Text style={[styles.itemTitle, item.completed && styles.completedText]}>
                  {item.title}
                </Text>
                <Text style={styles.itemMeta}>
                  {item.completed
                    ? 'Выполнено'
                    : item.dueAt < Date.now()
                      ? `Просрочено · ${formatDate(item.dueAt)}`
                      : formatDate(item.dueAt)}
                </Text>
              </View>
              <Pressable style={styles.deleteButton} onPress={() => removeReminder(item)}>
                <Text style={styles.deleteText}>Удалить</Text>
              </Pressable>
            </View>
          ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type StoredTimer = {
  initialSeconds: number;
  remainingSeconds: number;
  endAt: number | null;
  running: boolean;
  notificationId?: string;
};

function TimerScreen() {
  const [minutesInput, setMinutesInput] = useState('10');
  const [initialSeconds, setInitialSeconds] = useState(600);
  const [remainingSeconds, setRemainingSeconds] = useState(600);
  const [endAt, setEndAt] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [notificationId, setNotificationId] = useState<string | undefined>();
  const [ready, setReady] = useState(false);
  const completionHandled = useRef(false);

  useEffect(() => {
    loadJson<StoredTimer | null>(STORAGE.timer, null).then((stored) => {
      if (stored) {
        const remaining =
          stored.running && stored.endAt
            ? Math.max(0, Math.ceil((stored.endAt - Date.now()) / 1000))
            : stored.remainingSeconds;
        setInitialSeconds(stored.initialSeconds);
        setRemainingSeconds(remaining);
        setEndAt(remaining > 0 && stored.running ? stored.endAt : null);
        setRunning(remaining > 0 && stored.running);
        setNotificationId(remaining > 0 && stored.running ? stored.notificationId : undefined);
        setMinutesInput(String(Math.max(1, Math.ceil(stored.initialSeconds / 60))));
      }
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    const stored: StoredTimer = {
      initialSeconds,
      remainingSeconds,
      endAt,
      running,
      notificationId,
    };
    AsyncStorage.setItem(STORAGE.timer, JSON.stringify(stored));
  }, [ready, initialSeconds, remainingSeconds, endAt, running, notificationId]);

  useEffect(() => {
    if (!running || !endAt) return;

    const update = () => {
      const next = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next === 0 && !completionHandled.current) {
        completionHandled.current = true;
        setRunning(false);
        setEndAt(null);
        setNotificationId(undefined);
        Alert.alert('Время вышло', 'Таймер завершён.');
      }
    };

    update();
    const interval = setInterval(update, 250);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [running, endAt]);

  const chooseMinutes = (minutes: number) => {
    if (notificationId) {
      Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
      setNotificationId(undefined);
    }
    const seconds = minutes * 60;
    setMinutesInput(String(minutes));
    setInitialSeconds(seconds);
    setRemainingSeconds(seconds);
    setRunning(false);
    setEndAt(null);
    if (notificationId) {
      Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
      setNotificationId(undefined);
    }
    completionHandled.current = false;
  };

  const applyInput = () => {
    const minutes = Number(minutesInput.replace(',', '.'));
    if (!Number.isFinite(minutes) || minutes <= 0) {
      Alert.alert('Проверьте время', 'Введите количество минут больше нуля.');
      return false;
    }
    const seconds = Math.round(minutes * 60);
    if (notificationId) {
      Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
      setNotificationId(undefined);
    }
    setInitialSeconds(seconds);
    setRemainingSeconds(seconds);
    setEndAt(null);
    completionHandled.current = false;
    return true;
  };

  const startOrPause = async () => {
    if (running) {
      if (endAt) {
        setRemainingSeconds(Math.max(0, Math.ceil((endAt - Date.now()) / 1000)));
      }
      setRunning(false);
      setEndAt(null);
      if (notificationId) {
        await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
        setNotificationId(undefined);
      }
      return;
    }

    let seconds = remainingSeconds;
    if (seconds <= 0) {
      const minutes = Number(minutesInput.replace(',', '.'));
      if (!Number.isFinite(minutes) || minutes <= 0) {
        Alert.alert('Проверьте время', 'Введите количество минут больше нуля.');
        return;
      }
      seconds = Math.round(minutes * 60);
      setInitialSeconds(seconds);
      setRemainingSeconds(seconds);
    }

    completionHandled.current = false;
    const nextEndAt = Date.now() + seconds * 1000;
    setEndAt(nextEndAt);
    setRunning(true);

    const scheduledId = await scheduleLocalNotification('Время таймера вышло', nextEndAt).catch(
      () => undefined,
    );
    setNotificationId(scheduledId);
  };

  const reset = async () => {
    setRunning(false);
    setEndAt(null);
    setRemainingSeconds(initialSeconds);
    if (notificationId) {
      await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
      setNotificationId(undefined);
    }
    completionHandled.current = false;
  };

  const progress =
    initialSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / initialSeconds)) : 0;

  return (
    <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <SectionHeading title="Таймер" subtitle="Сосредоточьтесь на одном деле" />

      <View style={styles.timerCard}>
        <View style={styles.timerRing}>
          <View
            style={[
              styles.timerProgress,
              {
                borderColor: progress > 0 ? COLORS.blue : COLORS.border,
                opacity: 0.35 + progress * 0.65,
              },
            ]}
          >
            <Text style={styles.timerText}>{formatDuration(remainingSeconds)}</Text>
            <Text style={styles.timerState}>{running ? 'ИДЁТ' : 'ГОТОВ'}</Text>
          </View>
        </View>

        <View style={styles.timerActions}>
          <Pressable style={styles.secondaryButton} onPress={reset}>
            <Text style={styles.secondaryButtonText}>Сбросить</Text>
          </Pressable>
          <Pressable style={styles.roundPrimaryButton} onPress={startOrPause}>
            <Text style={styles.roundPrimaryText}>{running ? 'Пауза' : 'Старт'}</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryButton}
            onPress={() => {
              setRemainingSeconds((value) => value + 60);
              if (running && endAt) setEndAt(endAt + 60_000);
            }}
          >
            <Text style={styles.secondaryButtonText}>+1 мин</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.fieldLabel}>Свое время в минутах</Text>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, styles.grow]}
            value={minutesInput}
            onChangeText={setMinutesInput}
            keyboardType="decimal-pad"
            onEndEditing={applyInput}
          />
          <Pressable
            style={styles.primaryButton}
            onPress={() => {
              if (applyInput()) setRunning(false);
            }}
          >
            <Text style={styles.primaryButtonText}>Установить</Text>
          </Pressable>
        </View>
        <View style={styles.presetGrid}>
          {[1, 5, 10, 15, 25, 45].map((minutes) => (
            <Pressable
              key={minutes}
              style={[styles.preset, Number(minutesInput) === minutes && styles.presetActive]}
              onPress={() => chooseMinutes(minutes)}
            >
              <Text
                style={[
                  styles.presetNumber,
                  Number(minutesInput) === minutes && styles.presetTextActive,
                ]}
              >
                {minutes}
              </Text>
              <Text
                style={[
                  styles.presetUnit,
                  Number(minutesInput) === minutes && styles.presetTextActive,
                ]}
              >
                мин
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function ShoppingScreen() {
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [budget, setBudget] = useState(0);
  const [budgetInput, setBudgetInput] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    Promise.all([
      loadJson<ShoppingItem[]>(STORAGE.shopping, []),
      AsyncStorage.getItem(STORAGE.budget),
    ]).then(([storedItems, storedBudget]) => {
      const nextBudget = Number(storedBudget ?? 0);
      setItems(storedItems);
      setBudget(Number.isFinite(nextBudget) ? nextBudget : 0);
      setBudgetInput(nextBudget > 0 ? String(nextBudget) : '');
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(STORAGE.shopping, JSON.stringify(items));
    AsyncStorage.setItem(STORAGE.budget, String(budget));
  }, [ready, items, budget]);

  const total = useMemo(
    () => items.reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items],
  );
  const boughtTotal = useMemo(
    () =>
      items
        .filter((item) => item.bought)
        .reduce((sum, item) => sum + item.price * item.quantity, 0),
    [items],
  );
  const remaining = budget - total;

  const saveBudget = () => {
    const value = Number(budgetInput.replace(',', '.'));
    if (!Number.isFinite(value) || value < 0) {
      Alert.alert('Проверьте бюджет', 'Введите сумму не меньше нуля.');
      return;
    }
    setBudget(value);
  };

  const addItem = () => {
    const cleanName = name.trim();
    const parsedPrice = Number(price.replace(',', '.'));
    const parsedQuantity = Number(quantity.replace(',', '.'));
    if (!cleanName) {
      Alert.alert('Добавьте название', 'Напишите, что хотите купить.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      Alert.alert('Проверьте цену', 'Цена должна быть не меньше нуля.');
      return;
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      Alert.alert('Проверьте количество', 'Количество должно быть больше нуля.');
      return;
    }
    setItems((current) => [
      ...current,
      {
        id: uid(),
        name: cleanName,
        price: parsedPrice,
        quantity: parsedQuantity,
        bought: false,
      },
    ]);
    setName('');
    setPrice('');
    setQuantity('1');
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <SectionHeading title="Покупки" subtitle="Список и бюджет в одном месте" />

        <View style={styles.budgetCard}>
          <View style={styles.budgetTop}>
            <View>
              <Text style={styles.budgetLabel}>ПЛАН ПОКУПОК</Text>
              <Text style={styles.budgetTotal}>{formatMoney(total)}</Text>
            </View>
            <View style={styles.budgetRight}>
              <Text style={styles.budgetSmallLabel}>Бюджет</Text>
              <Text style={styles.budgetValue}>{formatMoney(budget)}</Text>
            </View>
          </View>
          <View style={styles.budgetTrack}>
            <View
              style={[
                styles.budgetFill,
                {
                  width: `${budget > 0 ? Math.min(100, (total / budget) * 100) : 0}%`,
                  backgroundColor: remaining >= 0 ? COLORS.green : COLORS.red,
                },
              ]}
            />
          </View>
          <Text style={[styles.budgetStatus, remaining < 0 && styles.dangerText]}>
            {budget <= 0
              ? 'Укажите бюджет ниже'
              : remaining >= 0
                ? `Останется ${formatMoney(remaining)}`
                : `Превышение на ${formatMoney(Math.abs(remaining))}`}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.fieldLabel}>Ваш бюджет</Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.grow]}
              value={budgetInput}
              onChangeText={setBudgetInput}
              keyboardType="decimal-pad"
              placeholder="Например, 10000"
              placeholderTextColor="#9BA4B7"
            />
            <Pressable style={styles.primaryButton} onPress={saveBudget}>
              <Text style={styles.primaryButtonText}>Сохранить</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.fieldLabel}>Новая покупка</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Название"
            placeholderTextColor="#9BA4B7"
          />
          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.grow]}
              value={price}
              onChangeText={setPrice}
              keyboardType="decimal-pad"
              placeholder="Цена"
              placeholderTextColor="#9BA4B7"
            />
            <TextInput
              style={[styles.input, styles.quantityInput]}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="decimal-pad"
              placeholder="Кол-во"
              placeholderTextColor="#9BA4B7"
            />
          </View>
          <Pressable style={[styles.primaryButton, styles.fullButton]} onPress={addItem}>
            <Text style={styles.primaryButtonText}>Добавить в список</Text>
          </Pressable>
        </View>

        <View style={styles.listHeadingRow}>
          <Text style={styles.listCaption}>
            {items.length ? `Список · ${items.length}` : 'Список пока пуст'}
          </Text>
          {items.length > 0 && (
            <Text style={styles.boughtCaption}>Куплено: {formatMoney(boughtTotal)}</Text>
          )}
        </View>

        {items.map((item) => (
          <View key={item.id} style={[styles.listCard, item.bought && styles.completedCard]}>
            <Pressable
              style={[styles.check, item.bought && styles.checkActive]}
              onPress={() =>
                setItems((current) =>
                  current.map((currentItem) =>
                    currentItem.id === item.id
                      ? { ...currentItem, bought: !currentItem.bought }
                      : currentItem,
                  ),
                )
              }
            >
              <Text style={styles.checkMark}>{item.bought ? '✓' : ''}</Text>
            </Pressable>
            <View style={styles.grow}>
              <Text style={[styles.itemTitle, item.bought && styles.completedText]}>
                {item.name}
              </Text>
              <Text style={styles.itemMeta}>
                {item.quantity} × {formatMoney(item.price)}
              </Text>
            </View>
            <View style={styles.itemPriceBlock}>
              <Text style={styles.itemPrice}>{formatMoney(item.price * item.quantity)}</Text>
              <Pressable
                onPress={() =>
                  setItems((current) => current.filter((currentItem) => currentItem.id !== item.id))
                }
              >
                <Text style={styles.deleteText}>Удалить</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionSubtitle}>{subtitle}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  app: { flex: 1, backgroundColor: COLORS.background },
  flex: { flex: 1 },
  grow: { flex: 1 },
  header: {
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'android' ? 18 : 8,
    paddingBottom: 12,
  },
  eyebrow: {
    color: COLORS.blue,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  title: { color: COLORS.ink, fontSize: 28, fontWeight: '800', marginTop: 2 },
  content: { flex: 1 },
  scrollContent: { paddingHorizontal: 18, paddingBottom: 32 },
  sectionHeading: { marginBottom: 16 },
  sectionTitle: { color: COLORS.ink, fontSize: 24, fontWeight: '800' },
  sectionSubtitle: { color: COLORS.muted, fontSize: 14, marginTop: 3 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  fieldLabel: {
    color: COLORS.ink,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 7,
    marginTop: 2,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FAFBFD',
    borderRadius: 14,
    paddingHorizontal: 14,
    color: COLORS.ink,
    fontSize: 16,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  primaryButton: {
    minHeight: 50,
    borderRadius: 14,
    paddingHorizontal: 17,
    backgroundColor: COLORS.blue,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  fullButton: { width: '100%', marginBottom: 0 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 99,
    backgroundColor: '#F0F2F7',
  },
  chipActive: { backgroundColor: COLORS.blueSoft },
  chipText: { color: COLORS.muted, fontWeight: '700', fontSize: 13 },
  chipTextActive: { color: COLORS.blue },
  listCaption: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginVertical: 8,
    textTransform: 'uppercase',
  },
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 17,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  completedCard: { opacity: 0.7, backgroundColor: '#F8F9FB' },
  check: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#CBD1DE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkActive: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  checkMark: { color: '#FFFFFF', fontWeight: '900' },
  itemTitle: { color: COLORS.ink, fontSize: 16, fontWeight: '700' },
  completedText: { textDecorationLine: 'line-through', color: COLORS.muted },
  itemMeta: { color: COLORS.muted, fontSize: 13, marginTop: 3 },
  deleteButton: { paddingVertical: 6, paddingLeft: 8 },
  deleteText: { color: COLORS.red, fontSize: 12, fontWeight: '700' },
  timerCard: {
    backgroundColor: COLORS.ink,
    borderRadius: 26,
    padding: 20,
    marginBottom: 16,
    alignItems: 'center',
  },
  timerRing: {
    width: 230,
    height: 230,
    borderRadius: 115,
    backgroundColor: '#253048',
    padding: 10,
    marginVertical: 8,
  },
  timerProgress: {
    flex: 1,
    borderRadius: 105,
    borderWidth: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerText: { color: '#FFFFFF', fontSize: 48, fontWeight: '800', letterSpacing: 1 },
  timerState: {
    color: '#AFB9CE',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 8,
  },
  timerActions: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  secondaryButton: {
    minWidth: 74,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: '#2B3751',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  secondaryButtonText: { color: '#D9E0EF', fontSize: 12, fontWeight: '700' },
  roundPrimaryButton: {
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: COLORS.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundPrimaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  preset: {
    width: '31%',
    minHeight: 72,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAFBFD',
  },
  presetActive: { backgroundColor: COLORS.blueSoft, borderColor: '#C6D0FF' },
  presetNumber: { color: COLORS.ink, fontSize: 22, fontWeight: '800' },
  presetUnit: { color: COLORS.muted, fontSize: 11, fontWeight: '700' },
  presetTextActive: { color: COLORS.blue },
  budgetCard: {
    backgroundColor: COLORS.ink,
    borderRadius: 22,
    padding: 18,
    marginBottom: 16,
  },
  budgetTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  budgetLabel: { color: '#AEB8CE', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  budgetTotal: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', marginTop: 4 },
  budgetRight: { alignItems: 'flex-end' },
  budgetSmallLabel: { color: '#AEB8CE', fontSize: 11 },
  budgetValue: { color: '#FFFFFF', fontSize: 16, fontWeight: '700', marginTop: 4 },
  budgetTrack: {
    height: 8,
    backgroundColor: '#303C57',
    borderRadius: 99,
    overflow: 'hidden',
    marginTop: 18,
  },
  budgetFill: { height: '100%', borderRadius: 99 },
  budgetStatus: { color: '#A7E8D1', fontSize: 13, fontWeight: '700', marginTop: 9 },
  dangerText: { color: '#FF9EAA' },
  quantityInput: { width: 100 },
  listHeadingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  boughtCaption: { color: COLORS.green, fontSize: 12, fontWeight: '700' },
  itemPriceBlock: { alignItems: 'flex-end', gap: 4 },
  itemPrice: { color: COLORS.ink, fontSize: 15, fontWeight: '800' },
  tabBar: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingBottom: Platform.OS === 'ios' ? 10 : 4,
  },
  tabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabIcon: { color: '#9AA4B8', fontSize: 25, fontWeight: '700' },
  tabLabel: { color: '#8A95AA', fontSize: 11, fontWeight: '700' },
  tabActive: { color: COLORS.blue },
});
