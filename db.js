// COIN CASH — Motor de Dados (Supabase Integration)
const SUPABASE_URL = 'https://orvpqwttjwtdzpjngzgx.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ydnBxd3R0and0ZHpwam5nemd4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgyMzE4MjksImV4cCI6MjA5MzgwNzgyOX0.7FoR5M4Y9prpDU3yMh4xWNZipyi-YLTdp1oll5Sxd1k';

const DB = {
  cache: { users:[], deposits:[], withdrawals:[], tasks_done:[], investments:[], notifications:[], messages:[] },
  _messagesLoaded: false,
  supabase: null,

  saveLocal() {
    // Apenas guardamos no local dados menores não essenciais pro DB
    const localData = { 
      tasks_done: this.cache.tasks_done, 
      investments: this.cache.investments, 
      notifications: this.cache.notifications
      // messages agora estao no Supabase — nao guardamos no local
    };
    localStorage.setItem('cv_db_cache', JSON.stringify(localData));
  },

  async loadSupabaseScript() {
    return new Promise((resolve) => {
      if (window.supabase) return resolve();
      const script = document.createElement('script');
      script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
      script.onload = resolve;
      document.head.appendChild(script);
    });
  },

  async init() {
    await this.loadSupabaseScript();
    this.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

    // Carrega do LocalStorage os dados não essenciais
    const cached = localStorage.getItem('cv_db_cache');
    if (cached) {
      try { 
        const parsed = JSON.parse(cached);
        this.cache.tasks_done = parsed.tasks_done || [];
        this.cache.investments = parsed.investments || [];
        this.cache.notifications = parsed.notifications || [];
        // messages agora vêm do Supabase, não do cache local
      } catch(e) {}
    }

    // Busca Users, Deposits e Withdrawals reais da nuvem
    try {
      const [uRes, dRes, wRes, mRes] = await Promise.all([
        this.supabase.from('users').select('*'),
        this.supabase.from('deposits').select('*'),
        this.supabase.from('withdrawals').select('*'),
        this.supabase.from('messages').select('*').order('created_at', { ascending: true })
      ]);

      if (uRes.error) console.error("Supabase Users Error:", uRes.error);
      if (dRes.error) console.error("Supabase Deposits Error:", dRes.error);
      if (wRes.error) console.error("Supabase Withdrawals Error:", wRes.error);
      if (mRes.error) console.error("Supabase Messages Error:", mRes.error);

      this.cache.users = uRes.data || [];
      
      this.cache.deposits = (dRes.data || []).map(d => ({
        ...d,
        userId: d.user_id,
        createdAt: d.date,
        method: d.method || 'outro',
        proof: d.receipt_image
      }));
      
      this.cache.withdrawals = (wRes.data || []).map(w => ({
        ...w,
        userId: w.user_id,
        createdAt: w.date
      }));

      this.cache.messages = (mRes.data || []).map(m => ({
        ...m,
        userId: m.user_id,
        createdAt: m.created_at
      }));
      this._messagesLoaded = true;

      // Se a tabela users estiver completamente vazia e não der erro de fetch, 
      // podemos criar o admin fantasma no cache apenas para não quebrar lógicas,
      // mas o login do admin é isolado no painel.
    } catch(err) {
      console.error('Falha de conexão com Supabase:', err);
      alert('Erro de conexão com o servidor na nuvem. Verifique sua internet.');
    }

    console.log('✅ COIN CASH — Supabase DB inicializado.');
  },

  getUsers() { return this.cache.users; },
  getUser(id) { return this.cache.users.find(u => u.id == id); },
  getUserByPhone(p) { return this.cache.users.find(u => u.phone == p); },

  async createUser(data) {
    const nu = {
      name: data.name, phone: data.phone, password: data.password, role: 'client',
      referral_code: 'CC' + Math.random().toString(36).substr(2,6).toUpperCase(),
      balance: 0, referred_by: data.referred_by || null, vip: 0,
      accounts: { emola: '', bep20: '', mpesa: '' }
    };
    
    const { data: inserted, error } = await this.supabase.from('users').insert([nu]).select().single();
    if (error) {
      console.error('Erro ao criar user:', error);
      alert('Erro ao criar usuário na nuvem.');
      return null;
    }
    
    this.cache.users.push(inserted);
    return inserted;
  },

  async updateUser(id, data) {
    const idx = this.cache.users.findIndex(u => u.id == id);
    if (idx >= 0) {
      if (data.balance !== undefined) data.balance = parseFloat(data.balance);
      
      const { data: updated, error } = await this.supabase.from('users').update(data).eq('id', id).select().single();
      if (!error && updated) {
        this.cache.users[idx] = updated;
        return updated;
      } else {
        console.error('Update user fail:', error);
      }
    }
  },

  getDeposits() { return this.cache.deposits; },
  async addDeposit(dep) {
    // dep tem: userId, amount, receipt_image
    // o supabase espera user_id em vez de userId, então vamos mapear
    const dbDep = {
      user_id: dep.userId,
      amount: dep.amount,
      method: dep.method || 'outro',
      receipt_image: dep.proof || dep.receipt_image,
      status: 'pending'
    };

    const { data: inserted, error } = await this.supabase.from('deposits').insert([dbDep]).select().single();
    if (error) { console.error('Add Deposit Fail:', error); return null; }
    
    // Mapear de volta pro formato do cache antigo se precisar, ou apenas usar snake_case
    inserted.userId = inserted.user_id; 
    inserted.createdAt = inserted.date;
    this.cache.deposits.push(inserted);
    return inserted;
  },
  async updateDeposit(id, data) {
    const { data: updated, error } = await this.supabase.from('deposits').update(data).eq('id', id).select().single();
    if (!error && updated) {
      const idx = this.cache.deposits.findIndex(d => d.id == id);
      if (idx >= 0) {
        updated.userId = updated.user_id;
        updated.createdAt = updated.date;
        this.cache.deposits[idx] = updated;
      }
    }
  },

  getWithdrawals() { return this.cache.withdrawals; },
  async addWithdrawal(wd) {
    const dbWd = {
      user_id: wd.userId,
      amount: wd.amount,
      method: wd.method,
      account: wd.account,
      status: 'pending'
    };

    const { data: inserted, error } = await this.supabase.from('withdrawals').insert([dbWd]).select().single();
    if (error) return null;

    inserted.userId = inserted.user_id;
    inserted.createdAt = inserted.date;
    this.cache.withdrawals.push(inserted);
    return inserted;
  },
  async updateWithdrawal(id, data) {
    const { data: updated, error } = await this.supabase.from('withdrawals').update(data).eq('id', id).select().single();
    if (!error && updated) {
      const idx = this.cache.withdrawals.findIndex(w => w.id == id);
      if (idx >= 0) {
        updated.userId = updated.user_id;
        updated.createdAt = updated.date;
        this.cache.withdrawals[idx] = updated;
      }
    }
  },

  getNotifications(userId) { return this.cache.notifications.filter(n => n.userId == userId); },
  async addNotification(n) {
    this.cache.notifications.push({ ...n, id: Date.now(), created_at: new Date().toISOString() });
    this.saveLocal();
  },
  markNotifRead(id) {
    const idx = this.cache.notifications.findIndex(n => n.id == id);
    if (idx >= 0) { this.cache.notifications[idx].read = true; this.saveLocal(); }
  },

  getMessages(userId) { return this.cache.messages ? this.cache.messages.filter(m => m.userId == userId) : []; },
  getAllMessages() { return this.cache.messages || []; },
  async addMessage(msg) {
    if (!this.cache.messages) this.cache.messages = [];
    const dbMsg = {
      user_id: msg.userId,
      sender: msg.sender,
      text: msg.text
    };
    const { data: inserted, error } = await this.supabase.from('messages').insert([dbMsg]).select().single();
    if (error) {
      console.error('Erro ao enviar mensagem:', error);
      // Fallback local
      this.cache.messages.push({ ...msg, id: Date.now(), createdAt: new Date().toISOString() });
      return;
    }
    inserted.userId = inserted.user_id;
    inserted.createdAt = inserted.created_at;
    this.cache.messages.push(inserted);
  },
  async refreshMessages() {
    try {
      const { data, error } = await this.supabase.from('messages').select('*').order('created_at', { ascending: true });
      if (!error && data) {
        this.cache.messages = data.map(m => ({ ...m, userId: m.user_id, createdAt: m.created_at }));
      }
    } catch(e) {}
  },

  getTasksDone(userId) { return this.cache.tasks_done.filter(t => t.userId == userId); },
  async addTaskDone(t) {
    this.cache.tasks_done.push({ ...t, id: Date.now(), created_at: new Date().toISOString() });
    this.saveLocal();
  },

  getInvestments(userId) { return userId ? this.cache.investments.filter(i => i.userId == userId) : this.cache.investments; },
  async addInvestment(inv) {
    this.cache.investments.push({ ...inv, id: Date.now(), created_at: new Date().toISOString() });
    this.saveLocal();
  },

  async deleteUser(id) {
    const { error } = await this.supabase.from('users').delete().eq('id', id);
    if (!error) {
      const idx = this.cache.users.findIndex(u => u.id == id);
      if (idx >= 0) this.cache.users.splice(idx, 1);
    }
  },

  getCurrentUser() { const id = localStorage.getItem('cv_current_user'); return id ? this.getUser(parseInt(id)) : null; },
  setCurrentUser(u) { if (u) localStorage.setItem('cv_current_user', u.id); else localStorage.removeItem('cv_current_user'); }
};

// ─── 9 PRODUTOS (MÁQUINAS DE MINERAÇÃO) ───────────────────────────
const CRYPTO_PRODUCTS = [
  { id: 1, vipLevel: 1, name: 'MINER1', fullName: 'Mineradora V1', logo: 'https://api.iconify.design/mdi/cpu-64-bit.svg?color=%2300a3ff', color: '#00a3ff', price: 300, dailyReturn: 33.00, days: 50, totalReturn: 1650, scarcity: 87, badge: 'Quase Esgotado' },
  { id: 2, vipLevel: 2, name: 'MINER2', fullName: 'Mineradora V2', logo: 'https://api.iconify.design/mdi/memory.svg?color=%23ef4444', color: '#ef4444', price: 500, dailyReturn: 55.00, days: 50, totalReturn: 2750, scarcity: 72, badge: null },
  { id: 3, vipLevel: 3, name: 'MINER3', fullName: 'Mineradora V3', logo: 'https://api.iconify.design/mdi/expansion-card-variant.svg?color=%239945ff', color: '#9945ff', price: 1000, dailyReturn: 110.00, days: 50, totalReturn: 5500, scarcity: 65, badge: null },
  { id: 4, vipLevel: 4, name: 'MINER4', fullName: 'Mineradora V4', logo: 'https://api.iconify.design/mdi/developer-board.svg?color=%232775ca', color: '#2775ca', price: 2000, dailyReturn: 220.00, days: 50, totalReturn: 11000, scarcity: 54, badge: null },
  { id: 5, vipLevel: 5, name: 'SERV1', fullName: 'Servidor Cloud S1', logo: 'https://api.iconify.design/mdi/server.svg?color=%23f3ba2f', color: '#f3ba2f', price: 3000, dailyReturn: 330.00, days: 50, totalReturn: 16500, scarcity: 48, badge: 'Popular' },
  { id: 6, vipLevel: 6, name: 'SERV2', fullName: 'Servidor Cloud S2', logo: 'https://api.iconify.design/mdi/server-network.svg?color=%2300aae4', color: '#00aae4', price: 5000, dailyReturn: 550.00, days: 50, totalReturn: 27500, scarcity: 41, badge: null },
  { id: 7, vipLevel: 7, name: 'SERV3', fullName: 'Servidor Cloud S3', logo: 'https://api.iconify.design/mdi/dns.svg?color=%2326a17b', color: '#26a17b', price: 8000, dailyReturn: 880.00, days: 50, totalReturn: 44000, scarcity: 33, badge: null },
  { id: 8, vipLevel: 8, name: 'SERV4', fullName: 'Servidor Cloud S4', logo: 'https://api.iconify.design/mdi/database.svg?color=%23627eea', color: '#627eea', price: 15000, dailyReturn: 1650.00, days: 50, totalReturn: 82500, scarcity: 22, badge: 'Premium' },
  { id: 9, vipLevel: 9, name: 'ASIC', fullName: 'Máquina ASIC Pro', logo: 'https://api.iconify.design/mdi/integrated-circuit.svg?color=%23f7931a', color: '#f7931a', price: 50000, dailyReturn: 5500.00, days: 50, totalReturn: 275000, scarcity: 11, badge: 'Exclusivo' }
];

// ─── 4 PRODUTOS DE AÇÕES (Stocks) ───────────────────────────
const STOCK_PRODUCTS = [
  { id: 101, name: 'AAPL', fullName: 'Apple Inc.', logo: 'https://upload.wikimedia.org/wikipedia/commons/3/31/Apple_logo_white.svg', color: '#ffffff', price: 1500, dailyReturn: 165.00, days: 50, totalReturn: 8250, scarcity: 80, badge: 'Popular', vipLevel: 2 },
  { id: 102, name: 'TSLA', fullName: 'Tesla', logo: 'https://upload.wikimedia.org/wikipedia/commons/b/bd/Tesla_Motors.svg', color: '#e82127', price: 3000, dailyReturn: 330.00, days: 50, totalReturn: 16500, scarcity: 65, badge: null, vipLevel: 3 },
  { id: 103, name: 'NVDA', fullName: 'Nvidia', logo: 'https://upload.wikimedia.org/wikipedia/commons/2/21/Nvidia_logo.svg', color: '#76b900', price: 6000, dailyReturn: 660.00, days: 50, totalReturn: 33000, scarcity: 40, badge: 'Em Alta', vipLevel: 5 },
  { id: 104, name: 'MSFT', fullName: 'Microsoft', logo: 'https://upload.wikimedia.org/wikipedia/commons/4/44/Microsoft_logo.svg', color: '#00a4ef', price: 10000, dailyReturn: 1100.00, days: 50, totalReturn: 55000, scarcity: 20, badge: 'Exclusivo', vipLevel: 7 }
];

// ─── DADOS DE PROVA SOCIAL ──────────────────
const SOCIAL_PROOF = [
  { type:'invest', name:'Carlos M.', amount:1000, product:'SOL' },
  { type:'withdraw', name:'Ana B.', amount:2500 },
  { type:'invest', name:'João P.', amount:5000, product:'BNB' },
  { type:'withdraw', name:'Maria F.', amount:15000 },
  { type:'invest', name:'David L.', amount:300, product:'stETH' },
  { type:'invest', name:'Fatima S.', amount:3000, product:'BNB' },
  { type:'withdraw', name:'Ricardo T.', amount:5000 },
  { type:'invest', name:'Isabel C.', amount:15000, product:'ETH' },
  { type:'withdraw', name:'Pedro N.', amount:750 },
  { type:'invest', name:'Luisa V.', amount:50000, product:'BTC' },
  { type:'invest', name:'Manuel A.', amount:2000, product:'USDC' },
  { type:'withdraw', name:'Sofia R.', amount:10000 },
  { type:'invest', name:'Tiago K.', amount:8000, product:'USDT' },
  { type:'withdraw', name:'Beatriz G.', amount:40000 },
  { type:'invest', name:'Nuno F.', amount:500, product:'TRX' },
];

const LIVE_COUNT = () => Math.floor(Math.random() * 80) + 180;
