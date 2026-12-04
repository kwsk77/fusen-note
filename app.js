// =========================================================
// FUSEN NOTE - メインアプリケーションロジック (app.js)
// =========================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-analytics.js";
import {
  getAuth,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  signInAnonymously,
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, getDocs, query, where, onSnapshot, collection } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Firebase設定（yotei-88e88）
const firebaseConfig = {
  apiKey: "AIzaSyDkS9VfMaVfyrZ5P5TJLK732TOI5M1DuJw",
  authDomain: "yotei-88e88.firebaseapp.com",
  projectId: "yotei-88e88",
  storageBucket: "yotei-88e88.firebasestorage.app",
  messagingSenderId: "61218783072",
  appId: "1:61218783072:web:bd22820cd3ad0867ac6805",
  measurementId: "G-G5MQ63EK27"
};

let db = null;
let auth = null;
let currentUser = null;
let isCloudEnabled = false;
let unsubscribeUserDoc = null;
let unsubscribeSchedules = null;
let unsubscribeSharedBoards = new Map();
let authMode = 'signup';

// =========================================================
// 日付・初期データ設定
// =========================================================
function getTodayDateStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const TODAY_STR = getTodayDateStr();

let userProfile = {
  name: 'あなた',
  bio: '全ボード共通プロフィール',
  emoji: '',
  color: 'bg-amber-500',
  imageUrl: ''
};

const INITIAL_BOARDS = [
  {
    id: 'board_personal',
    name: '自分用',
    description: '個人の予定・買い物・メモ（非共有）',
    icon: '👤',
    isPersonal: true,
    inviteCode: 'SELF-0001',
    members: [
      { id: 'p1', name: 'あなた', role: '自分専用', color: 'bg-amber-500', online: true, isMe: true }
    ]
  },
  {
    id: 'board_family',
    name: '家族',
    description: '家事の担当・ゴミ出し・ペット',
    icon: '🏠',
    inviteCode: 'FAM-8429',
    members: [
      { id: 'f1', name: 'あなた', role: 'オーナー', color: 'bg-amber-500', online: true, isMe: true },
      { id: 'f2', name: 'ママ', role: 'メンバー', color: 'bg-pink-500', online: true, isMe: false },
      { id: 'f3', name: 'パパ', role: 'メンバー', color: 'bg-sky-500', online: false, isMe: false }
    ]
  },
  {
    id: 'board_club',
    name: '部活',
    description: 'カギ閉め担当・部室掃除・備品',
    icon: '🏀',
    inviteCode: 'CLUB-3910',
    members: [
      { id: 'c1', name: 'あなた', role: 'オーナー', color: 'bg-amber-500', online: true, isMe: true },
      { id: 'c2', name: '佐藤（部長）', role: 'メンバー', color: 'bg-emerald-500', online: true, isMe: false },
      { id: 'c3', name: '田中', role: 'メンバー', color: 'bg-indigo-500', online: false, isMe: false }
    ]
  },
  {
    id: 'board_committee',
    name: '委員会',
    description: 'カギ閉め・朝の放送・資料発表',
    icon: '📋',
    inviteCode: 'COMM-5104',
    members: [
      { id: 'm1', name: 'あなた', role: 'オーナー', color: 'bg-amber-500', online: true, isMe: true },
      { id: 'm2', name: '鈴木（委員長）', role: 'メンバー', color: 'bg-violet-500', online: true, isMe: false },
      { id: 'm3', name: '高橋', role: 'メンバー', color: 'bg-teal-500', online: true, isMe: false }
    ]
  }
];

let boards = [];
let schedules = [];
let defaultHomeBoardId = localStorage.getItem('fusen_default_home_board_id') || 'board_personal';
let activeBoardId = defaultHomeBoardId;
let currentView = 'home';
let currentCalYear = new Date().getFullYear();
let currentCalMonth = new Date().getMonth();
let activeTaskCheckScheduleId = null;
let draftTasks = [];
let draftProfileState = { emoji: '', color: 'bg-amber-500', imageUrl: '' };
let aggregatedFilter = 'mine';

// 通知リマインダー設定（回数・時間帯・ON/OFF）
let notificationSettings = JSON.parse(localStorage.getItem('fusen_notification_settings') || 'null') || {
  enabled: false,
  count: 2,
  times: ['08:00', '19:00', '12:00', '15:00', '21:00']
};
let notificationCheckTimer = null;

// 長押しドラッグ並び替え用ステート（ボード一覧）
let dragBoardIndex = null;
let longPressTimer = null;
let isDraggingBoard = false;

// 左スワイプ選択→タップ貼り換え用ステート（今日の付箋）
let selectedSwapNoteId = null;
let swipeNoteId = null;
let swipeStartX = 0;
let swipeStartY = 0;
let swipeTriggered = false;
let noteSuppressNextClick = false;

// =========================================================
// 初期化・Firebaseリアルタイム同期
// =========================================================
async function initApp() {
  document.getElementById('headerDateLabel').textContent = formatDisplayDate(TODAY_STR);
  boards = JSON.parse(JSON.stringify(INITIAL_BOARDS));
  syncProfileNameIntoBoards(userProfile.name);

  renderBoardHeaderBadges();
  renderHomeView();
  renderCalendarView();
  updateNotificationDrawerUI();
  startNotificationScheduler();

  // URLパラメータの招待コード自動参加チェック (?invite=XXXX-0000)
  const urlParams = new URLSearchParams(window.location.search);
  const inviteParam = urlParams.get('invite');

  await initFirebaseSync(inviteParam);
}

async function initFirebaseSync(inviteParam) {
  try {
    if (!firebaseConfig.apiKey || firebaseConfig.apiKey === 'YOUR_API_KEY') {
      console.info('Firebase設定が未入力のためローカルモードで動作します');
      return;
    }

    const app = initializeApp(firebaseConfig);
    getAnalytics(app);
    db = getFirestore(app);
    auth = getAuth(app);

    // 一度ログインしたらアプリを閉じてもログイン状態を永続保持する
    await setPersistence(auth, browserLocalPersistence);

    onAuthStateChanged(auth, (user) => {
      if (!user) {
        currentUser = null;
        isCloudEnabled = false;
        if (unsubscribeUserDoc) unsubscribeUserDoc();
        if (unsubscribeSchedules) unsubscribeSchedules();
        unsubscribeSharedBoards.forEach(unsub => unsub());
        unsubscribeSharedBoards.clear();
        openAuthScreen();
        return;
      }

      currentUser = user;
      isCloudEnabled = true;
      closeAuthScreen();
      updateDrawerAccountStatus(user);

      // ユーザー設定＆参加ボード一覧を購読
      if (unsubscribeUserDoc) unsubscribeUserDoc();
      const userDocRef = doc(db, 'users', user.uid);
      unsubscribeUserDoc = onSnapshot(userDocRef, async (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.userProfile) {
            userProfile = { ...userProfile, ...data.userProfile };
          }
          if (Array.isArray(data.boards) && data.boards.length > 0) {
            boards = data.boards;
            if (data.defaultHomeBoardId && boards.some(b => b.id === data.defaultHomeBoardId)) {
              defaultHomeBoardId = data.defaultHomeBoardId;
              localStorage.setItem('fusen_default_home_board_id', defaultHomeBoardId);
              if (!window.__hasAppliedInitialHomeBoard) {
                activeBoardId = defaultHomeBoardId;
                window.__hasAppliedInitialHomeBoard = true;
              }
            }
            if (data.notificationSettings) {
              notificationSettings = { ...notificationSettings, ...data.notificationSettings };
              localStorage.setItem('fusen_notification_settings', JSON.stringify(notificationSettings));
              updateNotificationDrawerUI();
            }
            if (!boards.some(b => b.id === activeBoardId)) {
              activeBoardId = boards[0].id;
            }
          }
          syncSharedBoardsListeners();
          renderBoardHeaderBadges();
          renderHomeView();
          if (currentView === 'calendar') renderCalendarView();
        } else {
          // 新規登録時のニックネーム反映
          const pendingName = sessionStorage.getItem('pending_nickname');
          if (pendingName) {
            userProfile.name = pendingName;
            syncProfileNameIntoBoards(pendingName);
            sessionStorage.removeItem('pending_nickname');
          } else if (user.displayName && userProfile.name === 'あなた') {
            userProfile.name = user.displayName;
            syncProfileNameIntoBoards(user.displayName);
          }
          await saveUserSettingsToCloud();
          syncSharedBoardsListeners();
        }

        if (inviteParam && !window.__processedInviteParam) {
          window.__processedInviteParam = true;
          await joinBoardByInviteCode(inviteParam);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      });

      // 共有スケジュールコレクションをリアルタイム購読
      if (unsubscribeSchedules) unsubscribeSchedules();
      const schedulesColRef = collection(db, 'schedules');
      unsubscribeSchedules = onSnapshot(schedulesColRef, (snapshot) => {
        const items = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data();
          if (data && !data._deleted) {
            items.push(data);
          }
        });
        schedules = items;
        renderHomeView();
        if (currentView === 'calendar') renderCalendarView();
        if (!document.getElementById('aggregatedModal').classList.contains('hidden')) {
          renderAggregatedContent();
        }
      });
    });
  } catch (err) {
    console.error('Firebase initialization failed:', err);
    isCloudEnabled = false;
  }
}

// =========================================================
// アカウント登録・ログイン・ログアウト処理
// =========================================================
function openAuthScreen() {
  const el = document.getElementById('authScreen');
  if (el) el.classList.remove('hidden');
  const errEl = document.getElementById('authErrorMsg');
  if (errEl) errEl.classList.add('hidden');
}

function closeAuthScreen() {
  const el = document.getElementById('authScreen');
  if (el) el.classList.add('hidden');
}

function switchAuthMode(mode) {
  authMode = mode;
  const signupBtn = document.getElementById('authTabSignupBtn');
  const loginBtn = document.getElementById('authTabLoginBtn');
  const nickField = document.getElementById('authNicknameField');
  const submitBtn = document.getElementById('authSubmitBtn');
  const errEl = document.getElementById('authErrorMsg');
  if (errEl) errEl.classList.add('hidden');

  if (mode === 'signup') {
    signupBtn.className = 'py-1.5 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-2xs transition';
    loginBtn.className = 'py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
    nickField.classList.remove('hidden');
    submitBtn.textContent = '新規アカウントを作成して始める';
  } else {
    loginBtn.className = 'py-1.5 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-2xs transition';
    signupBtn.className = 'py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
    nickField.classList.add('hidden');
    submitBtn.textContent = 'ログインして始める';
  }
}

function showAuthError(err) {
  const errEl = document.getElementById('authErrorMsg');
  if (!errEl) return;
  const code = err?.code || '';
  let msg = '認証に失敗しました。入力内容をご確認ください。';
  if (code === 'auth/email-already-in-use') msg = 'このメールアドレスは既に登録されています。「ログイン」タブをお試しください。';
  else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') msg = 'メールアドレスまたはパスワードが正しくありません。';
  else if (code === 'auth/weak-password') msg = 'パスワードは6文字以上で設定してください。';
  else if (code === 'auth/operation-not-allowed') msg = 'Firebase Console側でこのログイン方法を有効にしてください。';
  errEl.textContent = msg;
  errEl.classList.remove('hidden');
}

async function loginWithGoogle() {
  if (!auth) return;
  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    showToast('Googleアカウントでログインしました！');
  } catch (err) {
    console.error(err);
    showAuthError(err);
  }
}

async function handleEmailAuthSubmit(event) {
  event.preventDefault();
  if (!auth) return;

  const email = document.getElementById('authEmailInput').value.trim();
  const password = document.getElementById('authPasswordInput').value;
  const nickname = document.getElementById('authNicknameInput').value.trim();

  try {
    if (authMode === 'signup') {
      if (nickname) {
        sessionStorage.setItem('pending_nickname', nickname);
      }
      await createUserWithEmailAndPassword(auth, email, password);
      showToast('アカウント登録が完了しました！');
    } else {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('ログインしました！');
    }
  } catch (err) {
    console.error(err);
    showAuthError(err);
  }
}

async function continueAsGuest() {
  if (!auth) {
    closeAuthScreen();
    return;
  }
  try {
    await signInAnonymously(auth);
    showToast('ゲストとして開始しました');
  } catch (err) {
    console.error(err);
    showAuthError(err);
  }
}

function updateDrawerAccountStatus(user) {
  const statusEl = document.getElementById('drawerAccountStatusLabel');
  const btnEl = document.getElementById('drawerAccountActionBtn');
  if (!statusEl || !btnEl) return;

  if (!user || user.isAnonymous) {
    statusEl.textContent = 'ゲスト利用中（端末限定）';
    btnEl.textContent = '本登録 / ログイン';
  } else {
    statusEl.textContent = user.email || user.displayName || 'ログイン済み';
    btnEl.textContent = 'ログアウト';
  }
}

async function handleAccountActionFromDrawer() {
  closeBoardDrawer();
  if (!auth) {
    openAuthScreen();
    return;
  }
  if (currentUser && !currentUser.isAnonymous) {
    await signOut(auth);
    boards = JSON.parse(JSON.stringify(INITIAL_BOARDS));
    schedules = [];
    userProfile = { name: 'あなた', bio: '全ボード共通プロフィール', emoji: '', color: 'bg-amber-500', imageUrl: '' };
    showToast('ログアウトしました');
  } else {
    openAuthScreen();
  }
}

async function saveUserSettingsToCloud() {
  if (!isCloudEnabled || !db || !currentUser) return;
  try {
    const userDocRef = doc(db, 'users', currentUser.uid);
    await setDoc(userDocRef, { userProfile, boards, defaultHomeBoardId, notificationSettings }, { merge: true });

    // 共有ボード（個人用以外）は共通の boards コレクションにも同期して招待コード検索＆リアルタイム共有可能にする
    for (const board of boards) {
      if (!board.isPersonal) {
        await saveSharedBoardToCloud(board);
      }
    }
  } catch (e) {
    console.error('Failed to save user settings:', e);
  }
}

async function saveSharedBoardToCloud(board) {
  if (!isCloudEnabled || !db || !currentUser || !board || board.isPersonal) return;
  try {
    const boardRef = doc(db, 'boards', board.id);
    await setDoc(boardRef, {
      id: board.id,
      name: board.name,
      description: board.description || '',
      icon: board.icon || '📝',
      inviteCode: (board.inviteCode || '').toUpperCase(),
      members: board.members || [],
      updatedAt: Date.now()
    }, { merge: true });
  } catch (e) {
    console.error('Failed to save shared board:', e);
  }
}

function syncSharedBoardsListeners() {
  if (!isCloudEnabled || !db || !currentUser) return;
  const activeSharedIds = new Set(boards.filter(b => !b.isPersonal).map(b => b.id));

  // 不要になったリスナーを解除
  unsubscribeSharedBoards.forEach((unsub, bId) => {
    if (!activeSharedIds.has(bId)) {
      unsub();
      unsubscribeSharedBoards.delete(bId);
    }
  });

  // 参加中の共有ボードの変更（新しいメンバーの参加やボード名変更など）をリアルタイム受信
  boards.forEach(board => {
    if (board.isPersonal || unsubscribeSharedBoards.has(board.id)) return;
    const boardRef = doc(db, 'boards', board.id);
    const unsub = onSnapshot(boardRef, (snap) => {
      if (!snap.exists()) return;
      const remote = snap.data();
      const idx = boards.findIndex(b => b.id === board.id);
      if (idx === -1) return;

      const local = boards[idx];
      const remoteJson = JSON.stringify({ name: remote.name, description: remote.description, icon: remote.icon, inviteCode: remote.inviteCode, members: remote.members });
      const localJson = JSON.stringify({ name: local.name, description: local.description, icon: local.icon, inviteCode: local.inviteCode, members: local.members });

      if (remoteJson !== localJson) {
        boards[idx] = {
          ...local,
          name: remote.name || local.name,
          description: remote.description ?? local.description,
          icon: remote.icon || local.icon,
          inviteCode: remote.inviteCode || local.inviteCode,
          members: Array.isArray(remote.members) ? remote.members : local.members
        };
        if (activeBoardId === board.id) renderBoardHeaderBadges();
        if (!document.getElementById('boardDrawer').classList.contains('hidden')) renderBoardDrawerList();
        if (!document.getElementById('shareModal').classList.contains('hidden') && activeBoardId === board.id) {
          renderSharedMembersList();
          document.getElementById('memberCountBadge').textContent = `${boards[idx].members.length}人が参加中`;
        }
      }
    });
    unsubscribeSharedBoards.set(board.id, unsub);
  });
}

async function saveSingleScheduleToCloud(item) {
  if (!isCloudEnabled || !db || !currentUser) return;
  try {
    const docRef = doc(db, 'schedules', item.id);
    await setDoc(docRef, item);
  } catch (e) {
    console.error('Failed to save schedule:', e);
  }
}

async function deleteSingleScheduleFromCloud(scheduleId) {
  if (!isCloudEnabled || !db || !currentUser) return;
  try {
    const docRef = doc(db, 'schedules', scheduleId);
    await setDoc(docRef, { id: scheduleId, _deleted: true });
  } catch (e) {
    console.error('Failed to delete schedule:', e);
  }
}

function saveSchedules() {
  schedules.forEach(item => saveSingleScheduleToCloud(item));
}

function getActiveBoard() {
  return boards.find(b => b.id === activeBoardId) || boards[0];
}

function getBoardSchedules() {
  const myUid = currentUser?.uid || '';
  return schedules.filter(s => {
    if (s.boardId !== activeBoardId) return false;
    // 「自分用」ボードの予定は、自分のアカウント(ownerUid)のものだけを表示（完全プライベート分離）
    if (activeBoardId === 'board_personal') {
      if (s.ownerUid && myUid && s.ownerUid !== myUid) return false;
      if (!s.ownerUid && s.createdBy && s.createdBy !== getCurrentUserName()) return false;
    }
    return true;
  });
}

function getCurrentUserName() {
  return (userProfile.name || 'あなた').trim() || 'あなた';
}

function syncProfileNameIntoBoards(newName) {
  const oldMeNames = new Set(['あなた']);
  const myUid = currentUser?.uid || '';
  boards.forEach(b => {
    // 個人用ボードに他人が混入していた場合は自分だけに戻す
    if (b.isPersonal || b.id === 'board_personal') {
      b.isPersonal = true;
      b.members = [
        {
          id: myUid || 'p1',
          uid: myUid,
          name: newName,
          role: '自分専用',
          color: userProfile.color || 'bg-amber-500',
          online: true,
          isMe: true
        }
      ];
      return;
    }
    b.members.forEach(m => {
      if (m.isMe || (myUid && m.uid === myUid)) {
        oldMeNames.add(m.name);
        m.name = newName;
        m.color = userProfile.color || m.color;
        if (myUid) m.uid = myUid;
      }
    });
  });
  schedules.forEach(s => {
    if (oldMeNames.has(s.createdBy)) s.createdBy = newName;
    if (oldMeNames.has(s.assignee)) s.assignee = newName;
  });
}

// =========================================================
// ユーティリティ関数
// =========================================================
const WEEKDAYS_JP = ['日', '月', '火', '水', '木', '金', '土'];

function formatDisplayDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${y}/${m}/${d} (${WEEKDAYS_JP[dt.getDay()]})`;
}

function formatShortMonthDay(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${m}月${d}日`;
}

function addDaysToDateStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getNoteColorClass(color) {
  const map = {
    yellow: 'note-yellow',
    blue: 'note-blue',
    pink: 'note-pink',
    green: 'note-green'
  };
  return map[color] || 'note-blue';
}

function getCalendarPillClass(color) {
  const map = {
    yellow: 'bg-[#fef08a]/85 text-amber-950 border-amber-300/70',
    blue: 'bg-[#dbeafe] text-slate-800 border-blue-200',
    pink: 'bg-[#fce7f3] text-pink-950 border-pink-200',
    green: 'bg-[#dcfce7] text-emerald-950 border-emerald-200'
  };
  return map[color] || 'bg-[#dbeafe] text-slate-800 border-blue-200';
}

function applyAvatarElement(el, profileObj) {
  if (!el) return;
  el.className = el.className.replace(/\bbg-\S+/g, '').trim();
  el.classList.add(profileObj.color || 'bg-amber-500');

  if (profileObj.imageUrl) {
    el.innerHTML = `<img src="${escapeHtml(profileObj.imageUrl)}" alt="アイコン" class="w-full h-full object-cover" onerror="this.remove();" />`;
  } else if (profileObj.emoji) {
    el.textContent = profileObj.emoji;
  } else {
    const initial = (profileObj.name || 'あ').slice(0, 1);
    el.textContent = initial;
  }
}

let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  document.getElementById('toastMessage').textContent = message;
  toast.classList.remove('opacity-0');
  toast.classList.add('opacity-100');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('opacity-100');
    toast.classList.add('opacity-0');
  }, 2400);
}

// =========================================================
// ヘッダー＆ボード情報描画
// =========================================================
function renderBoardHeaderBadges() {
  const board = getActiveBoard();
  if (!board) return;

  document.getElementById('headerBoardName').textContent = board.name;
  document.getElementById('headerShareCount').textContent = board.isPersonal ? '(個人)' : `(${board.members.length}人)`;

  const subtitleEl = document.getElementById('homeBoardSubtitle');
  if (subtitleEl) {
    subtitleEl.textContent = `${board.icon || '📌'} ${board.name}${board.description ? `（${board.description}）` : ''}`;
  }

  const footerEl = document.getElementById('footerShareInfo');
  if (footerEl) {
    if (board.isPersonal) {
      footerEl.textContent = `${board.name}: 自分だけのプライベートメモ`;
    } else {
      const names = board.members.map(m => m.name).join('・');
      footerEl.textContent = `${board.name} 共有中: ${names}`;
    }
  }
}

// =========================================================
// 画面切り替え（ホーム ⇔ カレンダー）
// =========================================================
function switchView(viewName) {
  currentView = viewName;
  const homeView = document.getElementById('homeView');
  const calendarView = document.getElementById('calendarView');

  if (viewName === 'calendar') {
    homeView.classList.add('hidden');
    calendarView.classList.remove('hidden');
    renderCalendarView();
  } else {
    calendarView.classList.add('hidden');
    homeView.classList.remove('hidden');
    renderHomeView();
  }
}

function toggleCalendarView() {
  switchView(currentView === 'home' ? 'calendar' : 'home');
}

// =========================================================
// VIEW A: ホーム画面の描画
// =========================================================
function renderHomeView() {
  const boardSchedules = getBoardSchedules();
  const todayContainer = document.getElementById('todayStickyList');
  const todayItems = boardSchedules
    .filter(s => s.date === TODAY_STR)
    .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.id.localeCompare(b.id));

  if (selectedSwapNoteId && !todayItems.some(i => i.id === selectedSwapNoteId)) {
    selectedSwapNoteId = null;
  }

  if (todayItems.length === 0) {
    todayContainer.innerHTML = `
      <div class="rounded-2xl border border-dashed border-slate-300/90 bg-white/60 p-6 text-center">
        <p class="text-sm font-medium text-slate-500">今日の付箋はまだありません</p>
        <p class="text-xs text-slate-400 mt-1">右上の「+追加」から予定やタスクを貼れます</p>
      </div>
    `;
  } else {
    todayContainer.innerHTML = todayItems.map((item, index) => {
      const isSelected = selectedSwapNoteId === item.id;
      const isSwapTarget = selectedSwapNoteId && !isSelected;
      const validTasks = (item.tasks || []).filter(t => t.text && t.text.trim() !== '');
      const doneCount = validTasks.filter(t => t.done).length;
      const taskBadge = validTasks.length > 0
        ? `<span class="text-[11px] font-medium text-slate-500 bg-white/70 px-2 py-0.5 rounded-full">${doneCount}/${validTasks.length} 完了</span>`
        : '';

      const assigneeBadge = item.assignee
        ? `<span class="text-[11px] font-bold text-slate-700 bg-white/75 px-2 py-0.5 rounded-full">👤 担当：${escapeHtml(item.assignee)}</span>`
        : '';

      const creatorBadge = item.createdBy
        ? `<span class="text-[10px] text-slate-500/90">追加：${escapeHtml(item.createdBy)}</span>`
        : '';

      const swapGuideBadge = isSelected
        ? `<span class="text-[10px] font-bold text-white bg-amber-600 px-2 py-0.5 rounded-full shadow-2xs">✋ 移動中（移動先をタップ）</span>`
        : isSwapTarget
          ? `<span class="text-[10px] font-bold text-amber-900 bg-amber-200/90 px-2 py-0.5 rounded-full">⇅ ここへ入れ替え</span>`
          : '';

      return `
        <div
          id="note-card-${item.id}"
          data-note-index="${index}"
          ontouchstart="startNoteSwipe('${item.id}', event)"
          ontouchmove="moveNoteSwipe(event)"
          ontouchend="endNoteSwipe()"
          onmousedown="startNoteMouseSwipe('${item.id}', event)"
          onclick="handleNoteCardClick('${item.id}')"
          style="-webkit-user-select: none; user-select: none;"
          class="sticky-note ${getNoteColorClass(item.color)} px-5 py-4 flex items-center justify-between gap-3 cursor-pointer select-none transition-all duration-150 ${
            isSelected
              ? '-translate-x-4 -rotate-1 shadow-xl ring-2 ring-amber-500 z-10'
              : isSwapTarget
                ? 'ring-2 ring-dashed ring-amber-400/80 opacity-95'
                : ''
          }"
        >
          <div class="flex-1 min-w-0 pointer-events-none">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-[20px] font-bold text-slate-700 tracking-tight truncate">${escapeHtml(item.title)}</span>
              ${taskBadge}
              ${swapGuideBadge}
            </div>
            <div class="flex items-center gap-2 flex-wrap mt-1.5">
              ${assigneeBadge}
              ${creatorBadge}
            </div>
          </div>

          <div
            class="w-12 h-12 rounded-full flex items-center justify-center font-bold text-lg shrink-0 select-none pointer-events-none ${
              item.isDone ? 'stamp-active' : 'stamp-inactive'
            }"
          >
            済
          </div>
        </div>
      `;
    }).join('');
  }

  // 今後の予定リスト（直近4件・閲覧専用・コンパクト間隔）
  const upcomingContainer = document.getElementById('upcomingList');
  const upcomingItems = boardSchedules
    .filter(s => s.date > TODAY_STR)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  if (upcomingItems.length === 0) {
    upcomingContainer.innerHTML = `
      <div class="py-5 text-center text-xs text-slate-400">
        今後の予定はありません
      </div>
    `;
  } else {
    upcomingContainer.innerHTML = upcomingItems.map(item => `
      <div class="py-2 first:pt-0.5 last:pb-0.5 select-none">
        <div class="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/80">
          <span class="text-[14px] font-bold text-slate-700 tracking-wide">${formatShortMonthDay(item.date)}</span>
          <div class="flex items-center gap-1.5 text-[11px]">
            ${item.assignee ? `<span class="font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">担当：${escapeHtml(item.assignee)}</span>` : ''}
            ${item.createdBy ? `<span class="text-slate-400">追加：${escapeHtml(item.createdBy)}</span>` : ''}
          </div>
        </div>
        <div class="pt-1 flex items-center justify-between gap-2">
          <span class="text-[13.5px] text-slate-600 font-medium">${escapeHtml(item.title)}</span>
          ${item.repeatRule ? `<span class="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">${escapeHtml(item.repeatRule)}</span>` : ''}
        </div>
      </div>
    `).join('');
  }
}

// =========================================================
// 今日の付箋 左スワイプ選択 → タップで入れ替え
// =========================================================
function getSortedTodayItems() {
  return getBoardSchedules()
    .filter(s => s.date === TODAY_STR)
    .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.id.localeCompare(b.id));
}

function toggleNoteSwapSelection(scheduleId) {
  noteSuppressNextClick = true;
  if (selectedSwapNoteId === scheduleId) {
    selectedSwapNoteId = null;
    renderHomeView();
    showToast('移動を解除しました');
  } else {
    selectedSwapNoteId = scheduleId;
    if (navigator.vibrate) navigator.vibrate(25);
    renderHomeView();
    showToast('移動したい場所の付箋をタップしてください');
  }

  setTimeout(() => {
    noteSuppressNextClick = false;
  }, 250);
}

function startNoteSwipe(scheduleId, event) {
  if (!event.touches || event.touches.length !== 1) return;
  const touch = event.touches[0];
  swipeNoteId = scheduleId;
  swipeStartX = touch.clientX;
  swipeStartY = touch.clientY;
  swipeTriggered = false;
}

function moveNoteSwipe(event) {
  if (!swipeNoteId || swipeTriggered || !event.touches || event.touches.length !== 1) return;
  const touch = event.touches[0];
  const dx = touch.clientX - swipeStartX;
  const dy = touch.clientY - swipeStartY;

  // スワイプ中に指の動きに合わせて付箋を少し左へ追従させる（未選択時）
  if (dx < 0 && Math.abs(dx) > Math.abs(dy)) {
    const cardEl = document.getElementById(`note-card-${swipeNoteId}`);
    if (cardEl && selectedSwapNoteId !== swipeNoteId) {
      const clampedDx = Math.max(-28, dx * 0.5);
      cardEl.style.transform = `translateX(${clampedDx}px)`;
    }
  }

  // 未選択の付箋を左方向へ40px以上スワイプしたら移動選択を発動
  if (selectedSwapNoteId !== swipeNoteId && dx < -40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    swipeTriggered = true;
    toggleNoteSwapSelection(swipeNoteId);
    return;
  }

  // 左スワイプで選択済みの付箋を右方向へ35px以上スワイプしたら元に戻してキャンセル
  if (selectedSwapNoteId === swipeNoteId && dx > 35 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    swipeTriggered = true;
    noteSuppressNextClick = true;
    selectedSwapNoteId = null;
    if (navigator.vibrate) navigator.vibrate(15);
    renderHomeView();
    showToast('移動をキャンセルしました');
    setTimeout(() => {
      noteSuppressNextClick = false;
    }, 250);
  }
}

function endNoteSwipe() {
  if (swipeNoteId && !swipeTriggered) {
    const cardEl = document.getElementById(`note-card-${swipeNoteId}`);
    if (cardEl) cardEl.style.transform = '';
  }
  swipeNoteId = null;
  swipeTriggered = false;
}

function startNoteMouseSwipe(scheduleId, event) {
  if (event.button !== 0) return;
  swipeNoteId = scheduleId;
  swipeStartX = event.clientX;
  swipeStartY = event.clientY;
  swipeTriggered = false;
}

function handleNoteCardClick(scheduleId) {
  if (noteSuppressNextClick) return;

  // 左スワイプ選択中の場合：タップした付箋と入れ替え（同じ付箋なら解除）
  if (selectedSwapNoteId) {
    if (selectedSwapNoteId === scheduleId) {
      selectedSwapNoteId = null;
      renderHomeView();
      showToast('移動をキャンセルしました');
      return;
    }

    const items = getSortedTodayItems();
    const fromIdx = items.findIndex(i => i.id === selectedSwapNoteId);
    const toIdx = items.findIndex(i => i.id === scheduleId);

    if (fromIdx !== -1 && toIdx !== -1) {
      const moved = items.splice(fromIdx, 1)[0];
      items.splice(toIdx, 0, moved);
      items.forEach((item, idx) => {
        item.order = idx;
        saveSingleScheduleToCloud(item);
      });
      if (navigator.vibrate) navigator.vibrate(15);
      showToast('付箋を入れ替えました');
    }

    selectedSwapNoteId = null;
    renderHomeView();
    return;
  }

  openTaskCheckModal(scheduleId);
}

// =========================================================
// ハンバーガーメニュー（ボード切り替え・長押し並び替え・編集・削除・作成）
// =========================================================
function openBoardDrawer() {
  document.getElementById('drawerUserName').textContent = getCurrentUserName();
  document.getElementById('drawerUserBio').textContent = userProfile.bio || '全ボード共通プロフィール';
  applyAvatarElement(document.getElementById('drawerUserAvatar'), userProfile);
  updateNotificationDrawerUI();
  renderBoardDrawerList();
  document.getElementById('boardDrawer').classList.remove('hidden');
}

// =========================================================
// 今日の予定ポップアップ通知機能（ON/OFF・回数・時間帯設定）
// =========================================================
function updateNotificationDrawerUI() {
  const toggleEl = document.getElementById('notifEnabledToggle');
  const summaryEl = document.getElementById('notifSummaryText');
  if (!toggleEl || !summaryEl) return;

  toggleEl.checked = !!notificationSettings.enabled;
  if (notificationSettings.enabled) {
    const activeTimes = (notificationSettings.times || []).slice(0, notificationSettings.count).join(' / ');
    summaryEl.textContent = `ON（1日${notificationSettings.count}回：${activeTimes}）`;
  } else {
    summaryEl.textContent = 'オフ（未完了の今日の予定を通知）';
  }
}

async function requestBrowserNotificationPermission() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission !== 'denied') {
    const res = await Notification.requestPermission();
    return res === 'granted';
  }
  return false;
}

async function toggleNotificationEnabled(isEnabled) {
  if (isEnabled) {
    await requestBrowserNotificationPermission();
  }
  notificationSettings.enabled = isEnabled;
  localStorage.setItem('fusen_notification_settings', JSON.stringify(notificationSettings));
  saveUserSettingsToCloud();
  updateNotificationDrawerUI();
  showToast(isEnabled ? '今日の予定リマインダーをONにしました' : 'リマインダー通知をOFFにしました');
}

function openNotificationModal() {
  closeBoardDrawer();
  document.getElementById('modalNotifEnabledToggle').checked = !!notificationSettings.enabled;
  document.getElementById('notifCountSelect').value = String(notificationSettings.count || 2);
  renderNotifTimeInputs();
  document.getElementById('notificationModal').classList.remove('hidden');
}

function closeNotificationModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('notificationModal').classList.add('hidden');
}

function renderNotifTimeInputs() {
  const count = Number(document.getElementById('notifCountSelect').value) || 1;
  const container = document.getElementById('notifTimeInputsContainer');
  const defaults = ['08:00', '19:00', '12:00', '15:00', '21:00'];

  let html = '';
  for (let i = 0; i < count; i++) {
    const val = (notificationSettings.times && notificationSettings.times[i]) || defaults[i] || '12:00';
    html += `
      <div class="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
        <span class="text-xs font-bold text-slate-600">${i + 1}回目の通知時刻</span>
        <input
          type="time"
          value="${val}"
          required
          class="notif-time-input px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-sm font-bold text-slate-800 focus:outline-none focus:border-amber-600"
        />
      </div>
    `;
  }
  container.innerHTML = html;
}

async function saveNotificationSettings(event) {
  event.preventDefault();
  const enabled = document.getElementById('modalNotifEnabledToggle').checked;
  const count = Number(document.getElementById('notifCountSelect').value) || 1;
  const inputs = Array.from(document.querySelectorAll('.notif-time-input'));
  const selectedTimes = inputs.map(inp => inp.value || '08:00');

  const mergedTimes = [...(notificationSettings.times || ['08:00', '19:00', '12:00', '15:00', '21:00'])];
  selectedTimes.forEach((t, idx) => { mergedTimes[idx] = t; });

  if (enabled) {
    await requestBrowserNotificationPermission();
  }

  notificationSettings = {
    enabled,
    count,
    times: mergedTimes
  };

  localStorage.setItem('fusen_notification_settings', JSON.stringify(notificationSettings));
  saveUserSettingsToCloud();
  updateNotificationDrawerUI();
  closeNotificationModal();
  showToast('通知の回数・時間帯を保存しました');
}

function getTodayPendingSchedulesForNotification() {
  const todayStr = getTodayDateStr();
  return schedules.filter(s => s.date === todayStr && !s.isDone);
}

function showInAppNotificationPopup(title, subtitle, bodyLines) {
  const popup = document.getElementById('inAppNotifPopup');
  if (!popup) return;
  document.getElementById('inAppNotifTitle').textContent = title;
  document.getElementById('inAppNotifSubtitle').textContent = subtitle;
  document.getElementById('inAppNotifBody').innerHTML = bodyLines.map(line => `<div>・${escapeHtml(line)}</div>`).join('');
  popup.classList.remove('hidden');
}

function closeInAppNotifPopup() {
  const popup = document.getElementById('inAppNotifPopup');
  if (popup) popup.classList.add('hidden');
}

async function fireTodayScheduleNotification(timeLabel, isTest = false) {
  const pendingItems = getTodayPendingSchedulesForNotification();
  if (!isTest && pendingItems.length === 0) return;

  const lines = pendingItems.length > 0
    ? pendingItems.map(item => {
        const b = boards.find(bd => bd.id === item.boardId);
        const boardTag = b ? `[${b.name}] ` : '';
        return `${boardTag}${item.title}${item.assignee ? `（担当:${item.assignee}）` : ''}`;
      })
    : ['今日の未完了の予定はありません（テスト表示）'];

  const title = isTest ? '🔔 テスト通知：今日の予定' : `🔔 今日の予定リマインダー（${timeLabel}）`;
  const subtitle = pendingItems.length > 0
    ? `未完了の付箋が ${pendingItems.length} 件あります`
    : 'すべての予定が完了しています';

  // 1. アプリ内リッチポップアップ表示
  showInAppNotificationPopup(title, subtitle, lines);

  // 2. OS・ブラウザ標準通知（許可されている場合）
  if ('Notification' in window && Notification.permission === 'granted') {
    const bodyText = lines.join('\n');
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (reg && reg.showNotification) {
        await reg.showNotification(title, {
          body: bodyText,
          icon: './icon-512.png',
          badge: './icon-512.png',
          tag: 'fusen-daily-reminder'
        });
      } else {
        new Notification(title, { body: bodyText, icon: './icon-512.png' });
      }
    } catch (e) {
      console.warn('Browser notification error:', e);
    }
  }
}

function triggerTestNotification() {
  fireTodayScheduleNotification('テスト', true);
}

function startNotificationScheduler() {
  if (notificationCheckTimer) clearInterval(notificationCheckTimer);

  const checkNow = () => {
    if (!notificationSettings.enabled) return;

    const now = new Date();
    const todayStr = getTodayDateStr();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const currentHHMM = `${hh}:${mm}`;

    const activeTimes = (notificationSettings.times || []).slice(0, notificationSettings.count);
    activeTimes.forEach((targetTime, idx) => {
      if (targetTime === currentHHMM) {
        const firedKey = `fusen_notif_fired_${todayStr}_${idx}_${targetTime}`;
        if (!localStorage.getItem(firedKey)) {
          localStorage.setItem(firedKey, '1');
          fireTodayScheduleNotification(targetTime, false);
        }
      }
    });
  };

  checkNow();
  notificationCheckTimer = setInterval(checkNow, 15000);
}

function closeBoardDrawer(event) {
  if (event && event.target !== event.currentTarget) return;
  cancelBoardLongPress();
  document.getElementById('boardDrawer').classList.add('hidden');
}

function startBoardLongPress(index, event) {
  if (event.button !== undefined && event.button !== 0) return;
  cancelBoardLongPress();

  longPressTimer = setTimeout(() => {
    isDraggingBoard = true;
    dragBoardIndex = index;
    if (navigator.vibrate) navigator.vibrate(25);
    renderBoardDrawerList();
    showToast('上下に動かして並び替えできます');
  }, 280);
}

function handleBoardPointerMove(event) {
  if (!isDraggingBoard || dragBoardIndex === null) return;
  event.preventDefault();

  const el = document.elementFromPoint(event.clientX, event.clientY);
  const card = el?.closest('[data-board-index]');
  if (!card) return;

  const targetIndex = Number(card.dataset.boardIndex);
  if (Number.isNaN(targetIndex) || targetIndex === dragBoardIndex) return;

  const moved = boards.splice(dragBoardIndex, 1)[0];
  boards.splice(targetIndex, 0, moved);
  dragBoardIndex = targetIndex;
  renderBoardDrawerList();
}

function endBoardLongPress() {
  if (isDraggingBoard) {
    isDraggingBoard = false;
    dragBoardIndex = null;
    saveUserSettingsToCloud();
    renderBoardDrawerList();
    showToast('並び順を保存しました');
  }
  cancelBoardLongPress();
}

function cancelBoardLongPress() {
  if (longPressTimer) {
    clearTimeout(longPressTimer);
    longPressTimer = null;
  }
}

function handleBoardCardClick(boardId) {
  if (isDraggingBoard) return;
  selectBoard(boardId);
}

function renderBoardDrawerList() {
  const container = document.getElementById('boardListContainer');
  if (!container) return;

  container.innerHTML = boards.map((board, index) => {
    const isActive = board.id === activeBoardId;
    const isPinnedHome = board.id === defaultHomeBoardId;
    const isDragging = isDraggingBoard && dragBoardIndex === index;
    const count = schedules.filter(s => s.boardId === board.id && s.date === TODAY_STR).length;

    return `
      <div
        data-board-index="${index}"
        onpointerdown="startBoardLongPress(${index}, event)"
        onclick="handleBoardCardClick('${board.id}')"
        class="w-full px-3 py-2.5 rounded-2xl border flex items-center justify-between gap-2 cursor-pointer transition ${
          isDragging
            ? 'bg-amber-100 border-amber-500 shadow-lg scale-[1.02] z-10'
            : isActive
              ? 'bg-amber-50/90 border-amber-400 shadow-2xs'
              : 'bg-white hover:bg-slate-50 border-slate-200/80'
        }"
      >
        <div class="flex items-center gap-2.5 min-w-0 flex-1 pointer-events-none">
          <span class="text-xl shrink-0">${board.icon || '📌'}</span>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-sm font-bold text-slate-800 truncate">${escapeHtml(board.name)}</span>
              ${isPinnedHome ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-200/80 text-amber-950">📌ホーム</span>' : ''}
              ${board.isPersonal ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">個人</span>' : ''}
            </div>
            <p class="text-[11px] text-slate-400 truncate mt-0.5">${escapeHtml(board.description || '')}</p>
          </div>
        </div>

        <div class="flex items-center gap-1 shrink-0">
          ${count > 0 ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 pointer-events-none">今日 ${count}</span>` : ''}
          <button
            type="button"
            onpointerdown="event.stopPropagation()"
            onclick="event.stopPropagation(); setDefaultHomeBoard('${board.id}');"
            title="${isPinnedHome ? '起動時のホーム画面に固定中' : 'このボードを起動時のホームに固定'}"
            class="w-7 h-7 rounded-lg flex items-center justify-center text-xs transition ${
              isPinnedHome
                ? 'bg-amber-400 text-white shadow-2xs'
                : 'bg-slate-100 hover:bg-amber-100 text-slate-400 hover:text-amber-800'
            }"
          >
            📌
          </button>
          <button
            type="button"
            onpointerdown="event.stopPropagation()"
            onclick="event.stopPropagation(); openEditBoardModal('${board.id}');"
            title="グループを編集・削除"
            class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-500 hover:text-amber-900 flex items-center justify-center text-xs transition"
          >
            ✎
          </button>
          <span class="text-slate-300 text-xs font-bold tracking-tighter pointer-events-none">⋮⋮</span>
        </div>
      </div>
    `;
  }).join('');
}

function setDefaultHomeBoard(boardId) {
  const board = boards.find(b => b.id === boardId);
  if (!board) return;

  defaultHomeBoardId = boardId;
  localStorage.setItem('fusen_default_home_board_id', boardId);
  saveUserSettingsToCloud();
  renderBoardDrawerList();
  showToast(`起動時のホーム画面を「${board.name}」に固定しました`);
}

function openEditBoardModal(boardId) {
  const board = boards.find(b => b.id === boardId);
  if (!board) return;

  document.getElementById('editBoardIdInput').value = board.id;
  document.getElementById('editBoardIconInput').value = board.icon || '📌';
  document.getElementById('editBoardNameInput').value = board.name || '';
  document.getElementById('editBoardDescInput').value = board.description || '';

  const deleteSection = document.getElementById('deleteBoardSection');
  if (board.isPersonal || boards.length <= 1) {
    deleteSection.classList.add('hidden');
  } else {
    deleteSection.classList.remove('hidden');
  }

  document.getElementById('editBoardModal').classList.remove('hidden');
}

function closeEditBoardModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('editBoardModal').classList.add('hidden');
}

function saveBoardEdit(event) {
  event.preventDefault();
  const id = document.getElementById('editBoardIdInput').value;
  const board = boards.find(b => b.id === id);
  if (!board) return;

  const newName = document.getElementById('editBoardNameInput').value.trim();
  if (!newName) {
    showToast('グループ名を入力してください');
    return;
  }

  board.icon = document.getElementById('editBoardIconInput').value.trim() || '📌';
  board.name = newName;
  board.description = document.getElementById('editBoardDescInput').value.trim();

  saveUserSettingsToCloud();
  renderBoardDrawerList();
  renderBoardHeaderBadges();
  closeEditBoardModal();
  showToast(`「${board.name}」を更新しました`);
}

function deleteTargetBoard() {
  const id = document.getElementById('editBoardIdInput').value;
  const board = boards.find(b => b.id === id);
  if (!board || board.isPersonal || boards.length <= 1) return;

  const deletedName = board.name;
  schedules.filter(s => s.boardId === id).forEach(s => deleteSingleScheduleFromCloud(s.id));
  schedules = schedules.filter(s => s.boardId !== id);
  boards = boards.filter(b => b.id !== id);

  if (activeBoardId === id) {
    activeBoardId = boards[0].id;
  }
  if (defaultHomeBoardId === id) {
    defaultHomeBoardId = boards[0].id;
    localStorage.setItem('fusen_default_home_board_id', defaultHomeBoardId);
  }

  saveUserSettingsToCloud();
  renderBoardDrawerList();
  renderBoardHeaderBadges();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  closeEditBoardModal();
  showToast(`「${deletedName}」を削除しました`);
}

function selectBoard(boardId) {
  activeBoardId = boardId;
  renderBoardHeaderBadges();
  if (currentView === 'calendar') {
    renderCalendarView();
  } else {
    renderHomeView();
  }
  closeBoardDrawer();
  const board = getActiveBoard();
  showToast(`「${board.name}」ボードに切り替えました`);
}

function createNewBoard() {
  const nameInput = document.getElementById('newBoardNameInput');
  const descInput = document.getElementById('newBoardDescInput');
  const name = nameInput.value.trim();
  const desc = descInput.value.trim();

  if (!name) {
    showToast('ボード名を入力してください');
    return;
  }

  const code = 'GRP-' + Math.floor(1000 + Math.random() * 9000);
  const myUid = currentUser?.uid || ('me_' + Date.now());
  const newBoard = {
    id: 'board_' + Date.now(),
    name,
    description: desc || '共有スケジュール',
    icon: '📝',
    inviteCode: code,
    members: [
      {
        id: myUid,
        uid: myUid,
        name: getCurrentUserName(),
        role: 'オーナー',
        color: userProfile.color || 'bg-amber-500',
        online: true,
        isMe: true
      }
    ]
  };

  boards.push(newBoard);
  saveUserSettingsToCloud();
  syncSharedBoardsListeners();
  nameInput.value = '';
  descInput.value = '';
  selectBoard(newBoard.id);
}

// =========================================================
// 自分の登録データ（プロフィール編集モーダル）
// =========================================================
function openProfileModal() {
  draftProfileState = {
    emoji: userProfile.emoji || '',
    color: userProfile.color || 'bg-amber-500',
    imageUrl: userProfile.imageUrl || ''
  };

  document.getElementById('profileNameInput').value = userProfile.name || 'あなた';
  document.getElementById('profileBioInput').value = userProfile.bio || '';
  document.getElementById('profileImageFileInput').value = '';
  updateProfilePreview();
  document.getElementById('profileModal').classList.remove('hidden');
}

function closeProfileModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('profileModal').classList.add('hidden');
}

function handleProfileImageUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      // Firestoreや端末に永続保存できるよう160x160pxに自動リサイズ＆圧縮
      const canvas = document.createElement('canvas');
      const maxSize = 160;
      canvas.width = maxSize;
      canvas.height = maxSize;
      const ctx = canvas.getContext('2d');

      // 中央正方形トリミング
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;

      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, maxSize, maxSize);
      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.8);

      draftProfileState.imageUrl = compressedDataUrl;
      updateProfilePreview();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function clearProfileImage() {
  draftProfileState.imageUrl = '';
  document.getElementById('profileImageFileInput').value = '';
  updateProfilePreview();
}

function selectProfileEmoji(emoji) {
  draftProfileState.emoji = emoji;
  draftProfileState.imageUrl = '';
  updateProfilePreview();
}

function selectProfileColor(colorClass) {
  draftProfileState.color = colorClass;
  updateProfilePreview();
}

function updateProfilePreview() {
  const previewEl = document.getElementById('profilePreviewAvatar');
  const clearBtn = document.getElementById('clearProfileImageBtn');
  const tempName = document.getElementById('profileNameInput').value.trim() || 'あなた';

  applyAvatarElement(previewEl, {
    name: tempName,
    emoji: draftProfileState.emoji,
    color: draftProfileState.color,
    imageUrl: draftProfileState.imageUrl
  });

  if (draftProfileState.imageUrl) {
    clearBtn.classList.remove('hidden');
  } else {
    clearBtn.classList.add('hidden');
  }
}

function saveUserProfile(event) {
  event.preventDefault();
  const newName = document.getElementById('profileNameInput').value.trim() || 'あなた';
  const newBio = document.getElementById('profileBioInput').value.trim();

  userProfile = {
    name: newName,
    bio: newBio || '全ボード共通プロフィール',
    emoji: draftProfileState.emoji,
    color: draftProfileState.color,
    imageUrl: draftProfileState.imageUrl
  };

  syncProfileNameIntoBoards(newName);
  saveUserSettingsToCloud();
  saveSchedules();

  renderBoardHeaderBadges();
  renderHomeView();
  renderCalendarView();

  if (!document.getElementById('boardDrawer').classList.contains('hidden')) {
    document.getElementById('drawerUserName').textContent = getCurrentUserName();
    document.getElementById('drawerUserBio').textContent = userProfile.bio;
    applyAvatarElement(document.getElementById('drawerUserAvatar'), userProfile);
    renderBoardDrawerList();
  }

  closeProfileModal();
  showToast('登録データを更新しました');
}

// =========================================================
// マイ予定まとめ（グループ別集約ビュー）
// =========================================================
function openAggregatedModal() {
  closeBoardDrawer();
  const meName = getCurrentUserName();
  document.getElementById('aggUserName').textContent = meName;
  applyAvatarElement(document.getElementById('aggUserAvatar'), userProfile);
  renderAggregatedContent();
  document.getElementById('aggregatedModal').classList.remove('hidden');
}

function closeAggregatedModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('aggregatedModal').classList.add('hidden');
}

function setAggregatedFilter(mode) {
  aggregatedFilter = mode;
  const mineBtn = document.getElementById('aggFilterMineBtn');
  const allBtn = document.getElementById('aggFilterAllBtn');

  if (mode === 'mine') {
    mineBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-2xs transition';
    allBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
  } else {
    allBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold bg-white text-slate-800 shadow-2xs transition';
    mineBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold text-slate-500 hover:text-slate-800 transition';
  }
  renderAggregatedContent();
}

function renderAggregatedContent() {
  const container = document.getElementById('aggregatedContentList');
  const meName = getCurrentUserName();
  const myUid = currentUser?.uid || '';

  const sectionsHtml = boards.map(board => {
    let items = schedules
      .filter(s => {
        if (s.boardId !== board.id || s.date < TODAY_STR) return false;
        if (board.isPersonal || board.id === 'board_personal') {
          if (s.ownerUid && myUid && s.ownerUid !== myUid) return false;
          if (!s.ownerUid && s.createdBy && s.createdBy !== meName) return false;
        }
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    if (aggregatedFilter === 'mine') {
      items = items.filter(s => s.assignee === meName);
    }

    const cardsHtml = items.length === 0
      ? `<p class="text-xs text-slate-400 py-3 text-center">該当する予定はありません</p>`
      : items.map(item => `
          <div
            onclick="jumpToBoardAndCheck('${board.id}', '${item.id}')"
            class="sticky-note ${getNoteColorClass(item.color)} px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
          >
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/80 text-slate-700">${formatShortMonthDay(item.date)}</span>
                <span class="text-sm font-bold text-slate-800 truncate">${escapeHtml(item.title)}</span>
              </div>
              <div class="flex items-center gap-2 mt-1 text-[10px] text-slate-600">
                ${item.assignee ? `<span>👤 担当：${escapeHtml(item.assignee)}</span>` : '<span>担当：指定なし</span>'}
                ${item.repeatRule ? `<span>・${escapeHtml(item.repeatRule)}</span>` : ''}
              </div>
            </div>
            <div class="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${item.isDone ? 'stamp-active' : 'stamp-inactive'}">
              済
            </div>
          </div>
        `).join('');

    return `
      <div class="bg-white/95 rounded-2xl border border-slate-200/80 p-3.5 shadow-2xs">
        <div class="flex items-center justify-between pb-2 mb-2.5 border-b border-slate-100">
          <div class="flex items-center gap-1.5">
            <span class="text-base">${board.icon || '📌'}</span>
            <span class="text-sm font-bold text-slate-800">${escapeHtml(board.name)}</span>
            <span class="text-[11px] font-bold text-slate-400">(${items.length}件)</span>
          </div>
          <button
            type="button"
            onclick="closeAggregatedModal(); selectBoard('${board.id}');"
            class="text-[11px] font-bold text-amber-800 hover:underline"
          >
            ボードを開く →
          </button>
        </div>
        <div class="flex flex-col gap-2">
          ${cardsHtml}
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = sectionsHtml;
}

function jumpToBoardAndCheck(boardId, scheduleId) {
  closeAggregatedModal();
  activeBoardId = boardId;
  renderBoardHeaderBadges();
  switchView('home');
  openTaskCheckModal(scheduleId);
}

// =========================================================
// 共有メンバー・招待コードモーダル
// =========================================================
function openShareModal() {
  const board = getActiveBoard();
  document.getElementById('shareModalBoardBadge').textContent = `${board.icon || '📌'} ${board.name}`;

  const personalNotice = document.getElementById('personalBoardShareNotice');
  const inviteBox = document.getElementById('shareInviteCodeSection');

  if (board.isPersonal) {
    if (personalNotice) personalNotice.classList.remove('hidden');
    if (inviteBox) inviteBox.classList.add('hidden');
  } else {
    if (personalNotice) personalNotice.classList.add('hidden');
    if (inviteBox) inviteBox.classList.remove('hidden');
    document.getElementById('inviteCodeDisplay').textContent = board.inviteCode;
    // 開いたタイミングで最新の共有ボード情報をクラウドへ確実に同期
    saveSharedBoardToCloud(board);
  }

  document.getElementById('memberCountBadge').textContent = board.isPersonal ? '個人専用ボード' : `${board.members.length}人が参加中`;
  renderSharedMembersList();
  document.getElementById('shareModal').classList.remove('hidden');
}

function closeShareModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('shareModal').classList.add('hidden');
}

function renderSharedMembersList() {
  const board = getActiveBoard();
  const container = document.getElementById('sharedMembersList');
  const myUid = currentUser?.uid || '';

  container.innerHTML = board.members.map(member => {
    const isThisMe = member.isMe || (myUid && member.uid === myUid);
    const avatarHtml = isThisMe && userProfile.imageUrl
      ? `<img src="${escapeHtml(userProfile.imageUrl)}" alt="${escapeHtml(member.name)}" class="w-full h-full object-cover" />`
      : (isThisMe && userProfile.emoji ? member.emoji : escapeHtml(member.name.slice(0, 1)));

    return `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200/70">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="relative w-9 h-9 rounded-full ${member.color || 'bg-amber-500'} text-white font-bold text-sm flex items-center justify-center overflow-hidden shrink-0">
            ${avatarHtml}
            <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${member.online ? 'bg-emerald-400' : 'bg-slate-300'}"></span>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <span class="text-sm font-bold text-slate-800 truncate">${escapeHtml(member.name)}</span>
              ${isThisMe ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">自分</span>' : ''}
            </div>
            <span class="text-[11px] text-slate-400">${escapeHtml(member.role)} ・ ${member.online ? '参加中' : 'オフライン'}</span>
          </div>
        </div>
        ${!isThisMe && !board.isPersonal ? `
          <button
            type="button"
            onclick="removeMember('${member.id}')"
            class="text-[11px] font-medium text-slate-400 hover:text-rose-600 px-2 py-1 rounded transition"
          >
            解除
          </button>
        ` : ''}
      </div>
    `;
  }).join('');
}

function removeMember(memberId) {
  const board = getActiveBoard();
  board.members = board.members.filter(m => m.id !== memberId);
  saveUserSettingsToCloud();
  saveSharedBoardToCloud(board);
  renderSharedMembersList();
  renderBoardHeaderBadges();
  document.getElementById('memberCountBadge').textContent = `${board.members.length}人が参加中`;
  showToast('メンバーを解除しました');
}

function regenerateInviteCode() {
  const board = getActiveBoard();
  if (board.isPersonal) return;
  const prefix = board.inviteCode.split('-')[0] || 'FUSEN';
  board.inviteCode = `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
  saveUserSettingsToCloud();
  saveSharedBoardToCloud(board);
  document.getElementById('inviteCodeDisplay').textContent = board.inviteCode;
  showToast('新しい招待コードを発行しました');
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return;
    }
  } catch (e) {
    // フォールバックへ
  }
  const tempInput = document.createElement('input');
  tempInput.value = text;
  document.body.appendChild(tempInput);
  tempInput.select();
  try {
    document.execCommand('copy');
    showToast(successMsg);
  } catch (e) {
    showToast('コピーに失敗しました');
  }
  document.body.removeChild(tempInput);
}

function copyInviteCode() {
  const board = getActiveBoard();
  if (board.isPersonal) {
    showToast('個人用ボードは招待できません');
    return;
  }
  saveSharedBoardToCloud(board);
  copyText(board.inviteCode, `「${board.name}」の招待コード（${board.inviteCode}）をコピーしました`);
}

function copyInviteUrl() {
  const board = getActiveBoard();
  if (board.isPersonal) {
    showToast('個人用ボードは招待できません');
    return;
  }
  saveSharedBoardToCloud(board);
  const url = `${window.location.origin}${window.location.pathname}?invite=${board.inviteCode}`;
  copyText(url, `「${board.name}」の招待リンクURLをコピーしました`);
}

async function joinBoardByInviteCode(rawCode) {
  const code = (rawCode || '').trim().toUpperCase();
  if (!code) {
    showToast('招待コードを入力してください');
    return;
  }

  if (code === 'SELF-0001') {
    showToast('個人用ボードのコードでは参加できません');
    return;
  }

  // 既に自分のボード一覧にある場合はそのボードへ切り替え
  const localMatch = boards.find(b => !b.isPersonal && (b.inviteCode || '').toUpperCase() === code);
  if (localMatch) {
    closeShareModal();
    selectBoard(localMatch.id);
    return;
  }

  if (!isCloudEnabled || !db || !currentUser) {
    showToast('クラウド接続中にお試しください');
    return;
  }

  try {
    const q = query(collection(db, 'boards'), where('inviteCode', '==', code));
    const snap = await getDocs(q);

    if (snap.empty) {
      showToast(`招待コード「${code}」のボードが見つかりませんでした`);
      return;
    }

    const remoteDoc = snap.docs[0];
    const remoteBoard = remoteDoc.data();
    const myUid = currentUser.uid;
    const myName = getCurrentUserName();

    const members = Array.isArray(remoteBoard.members) ? [...remoteBoard.members] : [];
    const alreadyMember = members.some(m => m.uid === myUid || m.id === myUid);

    if (!alreadyMember) {
      members.push({
        id: myUid,
        uid: myUid,
        name: myName,
        role: 'メンバー',
        color: userProfile.color || 'bg-sky-500',
        online: true,
        isMe: false
      });
    }

    const joinedBoard = {
      id: remoteBoard.id || remoteDoc.id,
      name: remoteBoard.name || '共有ボード',
      description: remoteBoard.description || '招待で参加した共有ボード',
      icon: remoteBoard.icon || '📝',
      inviteCode: code,
      members
    };

    // クラウド上の共有ボードのメンバーリストを更新
    await saveSharedBoardToCloud(joinedBoard);

    // 自分のボード一覧に追加して保存
    const existingIdx = boards.findIndex(b => b.id === joinedBoard.id);
    if (existingIdx >= 0) {
      boards[existingIdx] = joinedBoard;
    } else {
      boards.push(joinedBoard);
    }

    await saveUserSettingsToCloud();
    syncSharedBoardsListeners();

    const joinInput = document.getElementById('joinCodeInput');
    if (joinInput) joinInput.value = '';
    closeShareModal();
    selectBoard(joinedBoard.id);
    showToast(`「${joinedBoard.name}」ボードに参加しました！`);
  } catch (err) {
    console.error('Failed to join board:', err);
    showToast('ボードへの参加中にエラーが発生しました');
  }
}

async function handleJoinByCode() {
  const input = document.getElementById('joinCodeInput');
  await joinBoardByInviteCode(input ? input.value : '');
}

// =========================================================
// 担当者セレクトボックス生成ヘルパー
// =========================================================
function populateAssigneeSelect(selectEl, selectedValue) {
  const board = getActiveBoard();
  const options = [`<option value="">指定なし（任意）</option>`];
  board.members.forEach(m => {
    const isSel = selectedValue === m.name ? 'selected' : '';
    options.push(`<option value="${escapeHtml(m.name)}" ${isSel}>${escapeHtml(m.name)}</option>`);
  });
  if (selectedValue && !board.members.some(m => m.name === selectedValue)) {
    options.push(`<option value="${escapeHtml(selectedValue)}" selected>${escapeHtml(selectedValue)}</option>`);
  }
  selectEl.innerHTML = options.join('');
}

// =========================================================
// MODAL 1: タスクチェックポップアップ
// =========================================================
function openTaskCheckModal(scheduleId) {
  const item = schedules.find(s => s.id === scheduleId);
  if (!item) return;

  activeTaskCheckScheduleId = scheduleId;
  document.getElementById('taskCheckTitle').textContent = item.title;

  const metaParts = [];
  metaParts.push(`担当：${item.assignee || '指定なし'}`);
  if (item.createdBy) metaParts.push(`追加：${item.createdBy}`);
  document.getElementById('taskCheckMetaInfo').textContent = metaParts.join(' ／ ');

  draftTasks = (item.tasks && item.tasks.length > 0)
    ? item.tasks.map(t => ({ text: t.text, done: !!t.done }))
    : [{ text: item.title, done: !!item.isDone }];

  renderTaskCheckList();
  document.getElementById('taskCheckModal').classList.remove('hidden');
}

function renderTaskCheckList() {
  const container = document.getElementById('taskCheckList');
  container.innerHTML = draftTasks.map((t, idx) => `
    <label class="flex items-center gap-3 cursor-pointer select-none py-1">
      <input
        type="checkbox"
        ${t.done ? 'checked' : ''}
        onchange="toggleDraftTask(${idx}, this.checked)"
        style="accent-color: #1a73e8;"
        class="w-4 h-4 rounded border-slate-300 cursor-pointer shrink-0"
      />
      <span class="text-sm font-medium ${t.done ? 'text-slate-400 line-through' : 'text-slate-700'}">
        ${escapeHtml(t.text || '')}
      </span>
    </label>
  `).join('');
}

function toggleDraftTask(idx, isChecked) {
  if (draftTasks[idx]) {
    draftTasks[idx].done = isChecked;
    renderTaskCheckList();
  }
}

function saveTaskCheck() {
  const item = schedules.find(s => s.id === activeTaskCheckScheduleId);
  if (!item) return;

  item.tasks = draftTasks.map(t => ({ text: t.text, done: t.done }));
  const allChecked = item.tasks.length > 0 && item.tasks.every(t => t.done);
  item.isDone = allChecked;

  saveSingleScheduleToCloud(item);
  closeTaskCheckModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();

  showToast(allChecked ? `「${item.title}」に「済」ハンコを押しました！` : 'チェック状態を保存しました');
}

function closeTaskCheckModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('taskCheckModal').classList.add('hidden');
  activeTaskCheckScheduleId = null;
}

// =========================================================
// VIEW B: カレンダー画面の描画
// =========================================================
function renderCalendarView() {
  const boardSchedules = getBoardSchedules();
  document.getElementById('calendarMonthTitle').textContent = `${currentCalYear}年${currentCalMonth + 1}月`;

  const grid = document.getElementById('calendarGrid');
  const firstDayOfWeek = new Date(currentCalYear, currentCalMonth, 1).getDay();
  const daysInMonth = new Date(currentCalYear, currentCalMonth + 1, 0).getDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  let html = '';

  for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
    const dayNum = cellIdx - firstDayOfWeek + 1;
    const isCurrentMonth = dayNum >= 1 && dayNum <= daysInMonth;

    if (!isCurrentMonth) {
      html += `<div class="min-h-[78px] sm:min-h-[86px] border-r border-b border-slate-200 bg-slate-50/40"></div>`;
      continue;
    }

    const dateStr = `${currentCalYear}-${String(currentCalMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
    const dayOfWeek = cellIdx % 7;
    const isToday = dateStr === TODAY_STR;
    const daySchedules = boardSchedules.filter(s => s.date === dateStr);

    let dateColorClass = 'text-slate-700';
    if (dayOfWeek === 0) dateColorClass = 'text-rose-500';
    if (dayOfWeek === 6) dateColorClass = 'text-blue-600';

    const bgClass = isToday ? 'bg-[#f6e3ba]/80' : 'bg-white hover:bg-slate-50/90';

    const badgesHtml = daySchedules.map(s => `
      <div class="w-full text-left px-1.5 py-0.5 rounded-md border text-[11px] font-bold leading-tight truncate flex items-center gap-0.5 ${getCalendarPillClass(s.color)}">
        ${s.isDone ? '<span class="text-rose-500 font-extrabold shrink-0">✓</span>' : ''}
        <span class="truncate">${escapeHtml(s.title)}</span>
      </div>
    `).join('');

    html += `
      <button
        type="button"
        onclick="openDayDetailModal('${dateStr}')"
        class="${bgClass} min-h-[78px] sm:min-h-[86px] p-1 border-r border-b border-slate-200 flex flex-col items-center justify-start gap-1 transition cursor-pointer focus:outline-none"
      >
        <span class="text-xs font-bold ${dateColorClass} mt-0.5">${dayNum}</span>
        <div class="w-full flex flex-col gap-1 overflow-hidden">
          ${badgesHtml}
        </div>
      </button>
    `;
  }

  grid.innerHTML = html;
}

function changeMonth(delta) {
  currentCalMonth += delta;
  if (currentCalMonth < 0) {
    currentCalMonth = 11;
    currentCalYear--;
  } else if (currentCalMonth > 11) {
    currentCalMonth = 0;
    currentCalYear++;
  }
  renderCalendarView();
}

function goToTodayMonth() {
  const now = new Date();
  currentCalYear = now.getFullYear();
  currentCalMonth = now.getMonth();
  renderCalendarView();
}

// =========================================================
// MODAL 3: 日付詳細ポップアップ（カレンダー日付タップ時）
// =========================================================
function openDayDetailModal(dateStr) {
  const boardSchedules = getBoardSchedules();
  const modal = document.getElementById('dayDetailModal');
  document.getElementById('detailModalDateTitle').textContent = formatDisplayDate(dateStr);

  const addBtn = document.getElementById('detailAddBtn');
  addBtn.onclick = () => {
    closeDayDetailModal();
    openAddModal(dateStr);
  };

  const content = document.getElementById('detailModalContent');
  const items = boardSchedules.filter(s => s.date === dateStr);

  if (items.length === 0) {
    content.innerHTML = `
      <div class="py-8 text-center">
        <p class="text-sm text-slate-500 font-medium">この日の予定はありません</p>
        <button
          type="button"
          onclick="closeDayDetailModal(); openAddModal('${dateStr}')"
          class="mt-3 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-bold shadow-xs transition"
        >
          ＋ この日に予定を追加
        </button>
      </div>
    `;
  } else {
    content.innerHTML = items.map(item => {
      const validTasks = (item.tasks || []).filter(t => t.text && t.text.trim() !== '');
      const tasksHtml = validTasks.length > 0
        ? `<ul class="mt-2 space-y-1 text-xs text-slate-600">
            ${validTasks.map(t => `<li class="flex items-center gap-1.5"><span>・</span><span class="${t.done ? 'line-through text-slate-400' : ''}">${escapeHtml(t.text)}</span></li>`).join('')}
          </ul>`
        : '';

      return `
        <div class="sticky-note ${getNoteColorClass(item.color)} p-4 flex items-start justify-between gap-3">
          <div class="flex-1 min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-base font-bold text-slate-800">${escapeHtml(item.title)}</span>
              ${item.repeatRule ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 text-slate-600">${escapeHtml(item.repeatRule)}</span>` : ''}
            </div>
            <div class="flex items-center gap-2 flex-wrap mt-1 text-[11px]">
              <span class="font-bold text-slate-700 bg-white/75 px-2 py-0.5 rounded-full">👤 担当：${escapeHtml(item.assignee || '指定なし')}</span>
              ${item.createdBy ? `<span class="text-slate-500">追加：${escapeHtml(item.createdBy)}</span>` : ''}
            </div>
            ${tasksHtml}
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onclick="toggleStampFromDetail('${item.id}', '${dateStr}')"
              class="w-11 h-11 rounded-full flex items-center justify-center font-bold text-base ${
                item.isDone ? 'stamp-active' : 'stamp-inactive'
              }"
            >
              済
            </button>
            <button
              type="button"
              onclick="openEditModal('${item.id}')"
              class="px-3 py-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-700 text-xs font-bold shadow-2xs border border-slate-200/80 transition"
            >
              編集
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  modal.classList.remove('hidden');
}

function toggleStampFromDetail(scheduleId, dateStr) {
  const item = schedules.find(s => s.id === scheduleId);
  if (!item) return;
  item.isDone = !item.isDone;
  if (item.tasks && item.tasks.length > 0) {
    item.tasks.forEach(t => { t.done = item.isDone; });
  }
  saveSingleScheduleToCloud(item);
  openDayDetailModal(dateStr);
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
}

function closeDayDetailModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('dayDetailModal').classList.add('hidden');
}

// =========================================================
// MODAL 2: 新しい予定を追加モーダル
// =========================================================
function openAddModal(defaultDate) {
  const board = getActiveBoard();
  document.getElementById('addModalBoardBadge').textContent = `${board.icon || '📌'} ${board.name}`;
  document.getElementById('addTitleInput').value = '';

  const contentList = document.getElementById('addContentList');
  contentList.innerHTML = '';
  addNewContentRow('');

  populateAssigneeSelect(document.getElementById('addAssigneeSelect'), board.isPersonal ? getCurrentUserName() : '');

  selectAddColor('blue');
  document.getElementById('addDateInput').value = defaultDate || TODAY_STR;
  document.getElementById('addRepeatCheckbox').checked = false;
  document.getElementById('addRepeatOptionsBox').classList.add('hidden');
  document.getElementById('addRepeatTypeSelect').value = 'weekly';
  document.getElementById('addRepeatDaysInput').value = '';
  syncWeekdayWithSelectedDate();
  toggleRepeatTypeDetail();

  document.getElementById('addModal').classList.remove('hidden');
}

function closeAddModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('addModal').classList.add('hidden');
}

function addNewContentRow(value) {
  const container = document.getElementById('addContentList');
  const isFirst = container.children.length === 0;
  const row = document.createElement('div');
  row.className = 'flex items-center gap-2';
  row.innerHTML = `
    <input
      type="text"
      value="${escapeHtml(value)}"
      placeholder="例：フィルター掃除"
      class="add-content-input flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 text-slate-800 text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition"
    />
    ${!isFirst ? `
      <button
        type="button"
        onclick="this.parentElement.remove()"
        class="w-10 h-10 rounded-lg bg-[#ef5350] hover:bg-[#e53935] text-white font-bold text-lg flex items-center justify-center shrink-0 transition"
        aria-label="削除"
      >
        −
      </button>
    ` : ''}
  `;
  container.appendChild(row);
}

function selectAddColor(color) {
  document.getElementById('addColorInput').value = color;
  document.querySelectorAll('.add-color-swatch').forEach(btn => {
    if (btn.dataset.color === color) {
      btn.classList.remove('border', 'border-slate-300');
      btn.classList.add('border-2', 'border-[#784b2a]');
    } else {
      btn.classList.remove('border-2', 'border-[#784b2a]');
      btn.classList.add('border', 'border-slate-300');
    }
  });
}

function toggleAddRepeatOptions() {
  const checked = document.getElementById('addRepeatCheckbox').checked;
  const box = document.getElementById('addRepeatOptionsBox');
  if (checked) {
    box.classList.remove('hidden');
    syncWeekdayWithSelectedDate();
  } else {
    box.classList.add('hidden');
  }
}

function toggleRepeatTypeDetail() {
  const type = document.getElementById('addRepeatTypeSelect').value;
  const weeklyField = document.getElementById('repeatWeeklyField');
  const intervalField = document.getElementById('repeatIntervalField');
  if (type === 'weekly') {
    weeklyField.classList.remove('hidden');
    intervalField.classList.add('hidden');
  } else {
    weeklyField.classList.add('hidden');
    intervalField.classList.remove('hidden');
  }
}

function syncWeekdayWithSelectedDate() {
  const dateStr = document.getElementById('addDateInput').value;
  if (!dateStr) return;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  document.getElementById('addRepeatWeekdaySelect').value = String(dt.getDay());
}

function handleNewScheduleSubmit(event) {
  event.preventDefault();
  const title = document.getElementById('addTitleInput').value.trim();
  if (!title) return;

  const contentInputs = Array.from(document.querySelectorAll('.add-content-input'));
  const tasks = contentInputs
    .map(inp => inp.value.trim())
    .filter(txt => txt !== '')
    .map(txt => ({ text: txt, done: false }));

  const assignee = document.getElementById('addAssigneeSelect').value;
  const color = document.getElementById('addColorInput').value || 'blue';
  const baseDate = document.getElementById('addDateInput').value || TODAY_STR;
  const isRepeat = document.getElementById('addRepeatCheckbox').checked;
  const creatorName = getCurrentUserName();
  const ownerUid = currentUser?.uid || '';

  if (!isRepeat) {
    const newItem = {
      id: 'sch_' + Date.now(),
      boardId: activeBoardId,
      ownerUid,
      title,
      date: baseDate,
      color,
      isDone: false,
      createdBy: creatorName,
      assignee,
      seriesId: null,
      repeatRule: null,
      tasks
    };
    schedules.push(newItem);
    saveSingleScheduleToCloud(newItem);
  } else {
    const repeatType = document.getElementById('addRepeatTypeSelect').value;
    const seriesId = 'series_' + Date.now();
    let targetDates = [];
    let repeatRuleLabel = '';

    if (repeatType === 'weekly') {
      const targetWeekday = Number(document.getElementById('addRepeatWeekdaySelect').value);
      repeatRuleLabel = `毎週 ${WEEKDAYS_JP[targetWeekday]}曜日`;
      const [y, m, d] = baseDate.split('-').map(Number);
      const startDt = new Date(y, m - 1, d);
      const diff = (targetWeekday - startDt.getDay() + 7) % 7;
      const firstOccurrence = addDaysToDateStr(baseDate, diff);
      for (let i = 0; i < 6; i++) {
        targetDates.push(addDaysToDateStr(firstOccurrence, i * 7));
      }
    } else {
      const intervalDays = Math.max(1, Number(document.getElementById('addRepeatDaysInput').value) || 7);
      repeatRuleLabel = `${intervalDays}日おき`;
      for (let i = 0; i < 6; i++) {
        targetDates.push(addDaysToDateStr(baseDate, i * intervalDays));
      }
    }

    targetDates.forEach((dStr, idx) => {
      const newItem = {
        id: `sch_${Date.now()}_${idx}`,
        boardId: activeBoardId,
        ownerUid,
        title,
        date: dStr,
        color,
        isDone: false,
        createdBy: creatorName,
        assignee,
        seriesId,
        repeatRule: repeatRuleLabel,
        tasks: tasks.map(t => ({ ...t }))
      };
      schedules.push(newItem);
      saveSingleScheduleToCloud(newItem);
    });
  }

  closeAddModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  showToast(`「${title}」を追加しました`);
}

// =========================================================
// MODAL 4: 予定の編集モーダル
// =========================================================
function openEditModal(scheduleId) {
  const item = schedules.find(s => s.id === scheduleId);
  if (!item) return;

  closeDayDetailModal();

  document.getElementById('editScheduleId').value = item.id;
  document.getElementById('editTitleInput').value = item.title;
  document.getElementById('editDateInput').value = item.date;
  document.getElementById('editCreatorLabel').textContent = `追加者：${item.createdBy || 'あなた'}`;

  populateAssigneeSelect(document.getElementById('editAssigneeSelect'), item.assignee || '');
  selectEditColor(item.color || 'blue');

  const tasksContainer = document.getElementById('editTasksContainer');
  tasksContainer.innerHTML = '';
  const existingTasks = (item.tasks && item.tasks.length > 0) ? item.tasks : [{ text: '', done: false }];
  existingTasks.forEach(t => addEditTaskRow(t.text));

  const repeatBox = document.getElementById('repeatDisplayBox');
  const btnEditFollowing = document.getElementById('btnEditFollowing');
  const btnDeleteFollowing = document.getElementById('btnDeleteFollowing');

  if (item.seriesId && item.repeatRule) {
    repeatBox.textContent = `繰り返し設定：${item.repeatRule}`;
    btnEditFollowing.classList.remove('hidden');
    btnDeleteFollowing.classList.remove('hidden');
  } else {
    repeatBox.textContent = '繰り返し設定なし';
    btnEditFollowing.classList.add('hidden');
    btnDeleteFollowing.classList.add('hidden');
  }

  document.getElementById('editModal').classList.remove('hidden');
}

function closeEditModal(event) {
  if (event && event.target !== event.currentTarget) return;
  document.getElementById('editModal').classList.add('hidden');
}

function selectEditColor(color) {
  document.getElementById('editColorInput').value = color;
  document.querySelectorAll('.edit-color-swatch').forEach(btn => {
    if (btn.dataset.color === color) {
      btn.classList.remove('border', 'border-slate-300');
      btn.classList.add('border-2', 'border-[#784b2a]');
    } else {
      btn.classList.remove('border-2', 'border-[#784b2a]');
      btn.classList.add('border', 'border-slate-300');
    }
  });
}

function addEditTaskRow(textValue) {
  const container = document.getElementById('editTasksContainer');
  const row = document.createElement('div');
  row.className = 'flex items-center gap-2';
  row.innerHTML = `
    <input
      type="text"
      value="${escapeHtml(textValue || '')}"
      placeholder="タスク内容を入力"
      class="edit-task-input flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300/90 text-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400/50 focus:border-sky-400 transition"
    />
    <button
      type="button"
      onclick="this.parentElement.remove()"
      class="w-10 h-10 rounded-xl bg-[#ef5350] hover:bg-[#e53935] text-white font-bold text-lg flex items-center justify-center shrink-0 transition"
      aria-label="タスク削除"
    >
      −
    </button>
  `;
  container.appendChild(row);
}

function getEditedFormValues() {
  const title = document.getElementById('editTitleInput').value.trim();
  const assignee = document.getElementById('editAssigneeSelect').value;
  const date = document.getElementById('editDateInput').value;
  const color = document.getElementById('editColorInput').value || 'blue';
  const taskInputs = Array.from(document.querySelectorAll('.edit-task-input'));
  const tasks = taskInputs
    .map(inp => inp.value.trim())
    .filter(txt => txt !== '')
    .map(txt => ({ text: txt, done: false }));
  return { title, assignee, date, color, tasks };
}

function applyEditSingle() {
  const id = document.getElementById('editScheduleId').value;
  const item = schedules.find(s => s.id === id);
  if (!item) return;

  const vals = getEditedFormValues();
  if (!vals.title) {
    showToast('予定タイトルを入力してください');
    return;
  }

  item.title = vals.title;
  item.assignee = vals.assignee;
  item.date = vals.date;
  item.color = vals.color;
  item.tasks = vals.tasks;

  saveSingleScheduleToCloud(item);
  closeEditModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  showToast('予定を変更しました');
}

function applyEditFollowing() {
  const id = document.getElementById('editScheduleId').value;
  const target = schedules.find(s => s.id === id);
  if (!target || !target.seriesId) return;

  const vals = getEditedFormValues();
  if (!vals.title) {
    showToast('予定タイトルを入力してください');
    return;
  }

  schedules.forEach(s => {
    if (s.seriesId === target.seriesId && s.date >= target.date) {
      s.title = vals.title;
      s.assignee = vals.assignee;
      s.color = vals.color;
      s.tasks = vals.tasks.map(t => ({ ...t }));
      saveSingleScheduleToCloud(s);
    }
  });

  closeEditModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  showToast('これ以降の繰り返し予定をすべて変更しました');
}

function applyDeleteSingle() {
  const id = document.getElementById('editScheduleId').value;
  schedules = schedules.filter(s => s.id !== id);
  deleteSingleScheduleFromCloud(id);
  closeEditModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  showToast('予定を削除しました');
}

function applyDeleteFollowing() {
  const id = document.getElementById('editScheduleId').value;
  const target = schedules.find(s => s.id === id);
  if (!target || !target.seriesId) {
    applyDeleteSingle();
    return;
  }

  const toDelete = schedules.filter(s => s.seriesId === target.seriesId && s.date >= target.date);
  toDelete.forEach(s => deleteSingleScheduleFromCloud(s.id));
  schedules = schedules.filter(s => !(s.seriesId === target.seriesId && s.date >= target.date));

  closeEditModal();
  renderHomeView();
  if (currentView === 'calendar') renderCalendarView();
  showToast('これ以降の繰り返し予定をすべて削除しました');
}

// グローバルタッチ・マウス移動・解除リスナー
window.addEventListener('mousemove', (e) => {
  if (!swipeNoteId || swipeTriggered) return;
  const dx = e.clientX - swipeStartX;
  const dy = e.clientY - swipeStartY;
  if (selectedSwapNoteId !== swipeNoteId && dx < -40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    swipeTriggered = true;
    toggleNoteSwapSelection(swipeNoteId);
  } else if (selectedSwapNoteId === swipeNoteId && dx > 35 && Math.abs(dx) > Math.abs(dy) * 1.3) {
    swipeTriggered = true;
    noteSuppressNextClick = true;
    selectedSwapNoteId = null;
    renderHomeView();
    showToast('移動をキャンセルしました');
    setTimeout(() => {
      noteSuppressNextClick = false;
    }, 250);
  }
});

window.addEventListener('pointermove', (e) => {
  handleBoardPointerMove(e);
});

window.addEventListener('touchend', () => {
  endBoardLongPress();
  endNoteSwipe();
});

window.addEventListener('touchcancel', () => {
  endBoardLongPress();
  endNoteSwipe();
});

window.addEventListener('mouseup', () => {
  endBoardLongPress();
  endNoteSwipe();
});

window.addEventListener('pointerup', () => {
  endBoardLongPress();
});

window.addEventListener('pointercancel', () => {
  endBoardLongPress();
});

// HTMLのinlineイベントハンドラからモジュール関数を参照できるよう公開
Object.assign(window, {
  openAuthScreen,
  closeAuthScreen,
  switchAuthMode,
  loginWithGoogle,
  handleEmailAuthSubmit,
  continueAsGuest,
  handleAccountActionFromDrawer,
  openBoardDrawer,
  closeBoardDrawer,
  startBoardLongPress,
  handleBoardCardClick,
  startNoteSwipe,
  moveNoteSwipe,
  endNoteSwipe,
  startNoteMouseSwipe,
  handleNoteCardClick,
  openEditBoardModal,
  closeEditBoardModal,
  saveBoardEdit,
  deleteTargetBoard,
  setDefaultHomeBoard,
  selectBoard,
  createNewBoard,
  openProfileModal,
  closeProfileModal,
  handleProfileImageUpload,
  clearProfileImage,
  selectProfileEmoji,
  selectProfileColor,
  updateProfilePreview,
  saveUserProfile,
  openAggregatedModal,
  closeAggregatedModal,
  setAggregatedFilter,
  jumpToBoardAndCheck,
  toggleNotificationEnabled,
  openNotificationModal,
  closeNotificationModal,
  renderNotifTimeInputs,
  saveNotificationSettings,
  triggerTestNotification,
  closeInAppNotifPopup,
  openShareModal,
  closeShareModal,
  removeMember,
  regenerateInviteCode,
  copyInviteCode,
  copyInviteUrl,
  handleJoinByCode,
  openTaskCheckModal,
  closeTaskCheckModal,
  toggleDraftTask,
  saveTaskCheck,
  openAddModal,
  closeAddModal,
  addNewContentRow,
  selectAddColor,
  toggleAddRepeatOptions,
  toggleRepeatTypeDetail,
  syncWeekdayWithSelectedDate,
  handleNewScheduleSubmit,
  toggleCalendarView,
  switchView,
  changeMonth,
  goToTodayMonth,
  openDayDetailModal,
  closeDayDetailModal,
  toggleStampFromDetail,
  openEditModal,
  closeEditModal,
  selectEditColor,
  addEditTaskRow,
  applyEditSingle,
  applyEditFollowing,
  applyDeleteSingle,
  applyDeleteFollowing,
  TODAY_STR
});

window.addEventListener('DOMContentLoaded', initApp);