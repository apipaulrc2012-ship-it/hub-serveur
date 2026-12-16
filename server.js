/* Serveur "Hub des Monstres" - evenements et
   mises a jour. Aucune dependance.
   Lancer :  ADMIN_KEY=monmotdepasse node server.js
   Panneau admin : http://localhost:3000/admin */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const FILE = path.join(__dirname, 'state.json');
let KEY = process.env.ADMIN_KEY;
if (!KEY) {
  KEY = crypto.randomBytes(6).toString('hex');
  console.log('ADMIN_KEY non defini, cle ' +
    'temporaire : ' + KEY);
}

const empty = () => ({
  rev: 1, msg: null, events: [], gifts: [],
  boss: [], mons: [], ach: [], achDel: [],
  dev: {
    muts: {}, rar: {}, el: {},
    eggs: [], del: []
  }
});
let S = empty();
try {
  S = Object.assign(empty(),
    JSON.parse(fs.readFileSync(FILE, 'utf8')));
} catch (e) {}
function save() {
  S.rev++;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(S));
  fs.renameSync(tmp, FILE);
}
function clean() {
  const now = Date.now();
  S.events = S.events.filter(e => e.until > now);
  S.gifts = S.gifts.filter(g => g.until > now);
  S.boss = S.boss.filter(g => g.until > now);
  S.mons = S.mons.filter(g => g.until > now);
}

const str = (v, n) => String(v == null ? '' : v)
  .replace(/[<>&"'`]/g, '').trim().slice(0, n);
const num = (v, a, b, d) => {
  v = +v;
  if (!isFinite(v)) return d;
  return Math.max(a, Math.min(b, v));
};
const slug = s => str(s, 20).toLowerCase()
  .replace(/[^a-z0-9]/g, '');
const uid = () => crypto.randomBytes(4)
  .toString('hex');
const ASTAT = (
  'wins losses created pixel best crits ' +
  'dodges specials heals defs perfect ' +
  'clutch maxHit dmg mutWins maxLvl spent ' +
  'bought removed gold dia keyFights ' +
  'keyWins steals hardWins easyWins ores ' +
  'gems qAny found maxMuts totalMuts ' +
  'bossWins syrBought qkinds ' +
  'hcBest hcWins fusions').split(' ');
const MAXIMG = 60000;
const MAXN = 3;
/* Monstre (boss ou cadeau) valide ou null */
function foeOf(b) {
  const n = str(b.n, 16);
  if (!n) return null;
  let i = String(b.i || '');
  const okImg = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
  if (!okImg.test(i) || i.length > MAXIMG) {
    i = '';
  }
  const m = (Array.isArray(b.m) ? b.m : [])
    .map(x => String(x))
    .filter(x => /^[a-z0-9_]{1,24}$/.test(x))
    .slice(0, 6);
  const q = {};
  const qc = slug(b.qc).slice(0, 4);
  if (qc) m.forEach(k => { q[k] = qc; });
  const st = b.s || {};
  const f = k => Math.floor(num(st[k], 1, 200, 5));
  return {
    n, i,
    l: Math.floor(num(b.l, 1, 99, 1)),
    s: { pv: f('pv'), atk: f('atk'),
      def: f('def'), vit: f('vit') },
    m, q, e: slug(b.e)
  };
}
/* Cadeau d'un boss : monstre, evenement
   ou mutation (null si aucun) */
function rewardOf(b) {
  const r = b.rw;
  if (!r || !r.t || r.t === 'none') return null;
  if (r.t === 'mon') {
    const m = foeOf(r.mon || {});
    return m ? { t: 'mon', mon: m } : null;
  }
  if (r.t === 'ev') {
    const tg = String(r.tg || '');
    if (!/^[mq]:[a-z0-9_]{1,12}$/.test(tg)) {
      return null;
    }
    return {
      t: 'ev', tg,
      nm: str(r.nm, 30) || 'Boss vaincu',
      x: num(r.x, 0.1, 100, 3),
      min: Math.floor(num(r.min, 1, 10080, 60))
    };
  }
  if (r.t === 'mut') {
    const k = String(r.k || '');
    if (!/^[a-z0-9_]{1,24}$/.test(k)) {
      return null;
    }
    return {
      t: 'mut', k, qc: slug(r.qc).slice(0, 4)
    };
  }
  return null;
}
const until = b => Date.now() +
  num(b.min, 1, 10080, 60) * 60000;

/* Commandes admin : chaque commande valide
   ses donnees avant de modifier l'etat */
const CMD = {
  msg(b) {
    const t = str(b.t, 140);
    if (!t) return 'texte vide';
    S.msg = { id: uid(), t };
  },
  clearMsg() { S.msg = null; },
  event(b) {
    const t = str(b.t, 30);
    if (!/^[mq]:[a-z0-9_]{1,12}$/.test(t)) {
      return 'cible invalide (m:cle ou q:code)';
    }
    S.events.push({
      id: uid(), nm: str(b.nm, 30) || 'Evenement',
      t, x: num(b.x, 0.1, 100, 3),
      until: Date.now() +
        num(b.min, 1, 10080, 60) * 60000
    });
  },
  gift(b) {
    S.gifts.push({
      id: uid(),
      nm: str(b.nm, 30) || 'Cadeau',
      stars: Math.floor(num(b.stars, 1, 10, 1)),
      until: Date.now() +
        num(b.min, 1, 10080, 60) * 60000
    });
  },
  delEvent(b) {
    S.events = S.events.filter(e => e.id !== b.id);
    S.gifts = S.gifts.filter(g => g.id !== b.id);
  },
  boss(b) {
    if (S.boss.length >= MAXN) {
      return 'maximum ' + MAXN + ' boss';
    }
    const f = foeOf(b);
    if (!f) return 'nom requis';
    f.id = uid();
    f.stars = Math.floor(num(b.stars, 0, 10, 0));
    f.until = until(b);
    const rw = rewardOf(b);
    const t = b.rw && b.rw.t;
    if (t && t !== 'none' && !rw) {
      return 'cadeau invalide';
    }
    if (rw) f.rw = rw;
    S.boss.push(f);
  },
  delBoss(b) {
    S.boss = S.boss.filter(x => x.id !== b.id);
  },
  giveMon(b) {
    if (S.mons.length >= MAXN) {
      return 'maximum ' + MAXN + ' cadeaux';
    }
    const f = foeOf(b);
    if (!f) return 'nom requis';
    f.id = uid();
    f.until = until(b);
    S.mons.push(f);
  },
  delMon(b) {
    S.mons = S.mons.filter(x => x.id !== b.id);
  },
  ach(b) {
    const id = 'x_' + slug(b.id);
    const n = str(b.n, 40);
    if (id === 'x_' || !n) {
      return 'identifiant et nom requis';
    }
    if (!ASTAT.includes(b.st)) {
      return 'statistique inconnue';
    }
    const a = {
      id, n, d: str(b.d, 80), st: b.st,
      g: Math.floor(num(b.g, 1, 100000, 1))
    };
    const i = S.ach.findIndex(x => x.id === id);
    if (i >= 0) S.ach[i] = a;
    else if (S.ach.length >= 60) {
      return 'maximum 60 succès';
    } else S.ach.push(a);
  },
  delAch(b) {
    const id = str(b.id, 24);
    if (id.startsWith('x_')) {
      S.ach = S.ach.filter(x => x.id !== id);
    } else if (id &&
      !S.achDel.includes(id)) {
      S.achDel.push(id);
    }
  },
  restoreAch(b) {
    S.achDel = S.achDel.filter(
      x => x !== b.id);
  },
  mut(b) {
    const id = 'x_' + slug(b.id);
    if (id === 'x_') return 'identifiant requis';
    const nm = str(b.nm, 24);
    if (!nm) return 'nom requis';
    const m = {
      n: (str(b.em, 4).split(' ')[0] || '🧪') +
        ' ' + nm,
      b: {}
    };
    const t = [];
    const bn = { pv: 'PV', atk: 'Attaque',
      def: 'Défense', vit: 'Vitesse' };
    for (const k in bn) {
      const v = num(b[k], -10, 10, 0);
      if (!v) continue;
      m.b[k] = v;
      t.push((v > 0 ? '+' : '') + v +
        ' ' + bn[k]);
    }
    const dg = num(b.dg, 0, 50, 0);
    const cc = num(b.cc, 0, 50, 0);
    const fd = num(b.fd, 0, 10, 0);
    const rd = num(b.rd, 0, 10, 0);
    const rg = num(b.rg, 0, 10, 0);
    if (dg) { m.dg = dg / 100;
      t.push('+' + dg + ' % esquive'); }
    if (cc) { m.cc = cc / 100;
      t.push('+' + cc + ' % critique'); }
    if (fd) { m.fd = fd;
      t.push('+' + fd + ' dégâts'); }
    if (rd) { m.rd = rd;
      t.push('-' + rd + ' dégâts subis'); }
    if (rg) { m.rg = rg;
      t.push('+' + rg + ' PV / tour'); }
    m.d = t.join(', ') || 'Aucun effet';
    S.dev.muts[id] = m;
  },
  rar(b) {
    const c = slug(b.id).slice(0, 4);
    const nm = str(b.nm, 20);
    if (!c || !nm) return 'code et nom requis';
    const col = /^#[0-9a-f]{6}$/i.test(b.col)
      ? b.col : '#ff8800';
    S.dev.rar[c] = {
      pre: (str(b.em, 4).split(' ')[0] || '💎') +
        ' ',
      mul: num(b.mul, 0.1, 6, 2),
      n: 'version ' + nm,
      p: num(b.p, 0.01, 20, 1) / 100,
      t: b.t === 'o' ? 'o' : 'p',
      cls: '', col
    };
  },
  el(b) {
    const id = 'e_' + slug(b.id);
    const nm = str(b.nm, 20);
    if (id === 'e_' || !nm) {
      return 'identifiant et nom requis';
    }
    S.dev.el[id] = {
      e: str(b.em, 4).split(' ')[0] || '🔮',
      n: nm,
      s: slug(b.s) ? [slug(b.s)] : [],
      w: slug(b.w)
    };
  },
  egg(b) {
    const nm = str(b.nm, 16).toLowerCase();
    if (!nm) return 'prénom requis';
    S.dev.eggs.push({
      nm, mu: str(b.mu, 20), q: slug(b.q),
      el: str(b.el, 20), fx: slug(b.fx)
    });
  },
  hide(b) {
    const k = str(b.k, 24);
    if (!k) return 'cle requise';
    if (!S.dev.del.includes(k)) {
      S.dev.del.push(k);
    }
  },
  unhide(b) {
    S.dev.del = S.dev.del.filter(x => x !== b.k);
  },
  delDev(b) {
    const w = b.w, k = b.k;
    if (w === 'muts' || w === 'rar' ||
      w === 'el') delete S.dev[w][k];
    if (w === 'eggs') S.dev.eggs.splice(+k, 1);
  }
};

const HEAD = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'content-type,x-admin-key',
  'Access-Control-Allow-Methods':
    'GET,POST,OPTIONS'
};
const send = (res, code, obj, type) => {
  res.writeHead(code, Object.assign({
    'Content-Type': type ||
      'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, HEAD));
  res.end(typeof obj === 'string'
    ? obj : JSON.stringify(obj));
};
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length &&
    crypto.timingSafeEqual(x, y);
};
const fails = {};
function limited(ip) {
  const now = Date.now();
  const f = fails[ip] || { n: 0, t: now };
  if (now - f.t > 60000) { f.n = 0; f.t = now; }
  fails[ip] = f;
  return f.n >= 10;
}

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, HEAD);
    return res.end();
  }
  const url = req.url.split('?')[0];
  if (req.method === 'GET' && url === '/api/state') {
    clean();
    return send(res, 200, S);
  }
  if (req.method === 'GET' &&
    (url === '/admin' || url === '/')) {
    const f = path.join(__dirname, 'admin.html');
    return send(res, 200,
      fs.readFileSync(f, 'utf8'),
      'text/html; charset=utf-8');
  }
  if (req.method === 'POST' &&
    url === '/api/admin') {
    const ip = req.socket.remoteAddress;
    if (limited(ip)) {
      return send(res, 429, { error: 'trop d\'essais' });
    }
    let body = '';
    req.on('data', c => {
      body += c;
      if (body.length > 300000) req.destroy();
    });
    req.on('end', () => {
      if (!same(req.headers['x-admin-key'] || '',
        KEY)) {
        fails[ip].n++;
        return send(res, 401,
          { error: 'mauvaise clé' });
      }
      let b;
      try { b = JSON.parse(body); } catch (e) {
        return send(res, 400, { error: 'JSON' });
      }
      const fn = Object.prototype
        .hasOwnProperty.call(CMD, b.cmd)
        ? CMD[b.cmd] : null;
      if (!fn) {
        return send(res, 400,
          { error: 'commande inconnue' });
      }
      const err = fn(b);
      if (err) {
        return send(res, 400, { error: err });
      }
      save();
      clean();
      send(res, 200, S);
    });
    return;
  }
  send(res, 404, { error: 'introuvable' });
}).listen(PORT, () => {
  console.log('Serveur sur le port ' + PORT);
  console.log('Admin : http://localhost:' +
    PORT + '/admin');
});
     
