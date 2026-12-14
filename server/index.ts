import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { Server, Socket } from 'socket.io';
import { BotLevel, Hand, InviteMsg, RoomSettings, SEATS, Seat, TischChatMsg, cleanSettings, seatTeam, tischLabel } from '../shared/types';
import { GameError, Room, ServerPlayer } from './game';
import {
  Account, AuthError, DATA_DIR, acceptFriend, areFriends, avatarFile, avatarUrl, byId, byToken, changePassword, friendRequest, friendsView, leaderboardJson,
  addKorken, allNames, claimBonus, findByName, login, logout, register, removeAvatar, removeFriend, rename, resetProgress, setAvatar, setKorkenNotify, setLook, setSipsPerBeer, touchSeen, view,
} from './accounts';
import { bjDeal, bjDouble, bjHit, bjStand, blackjackState, collectRisk, forgetCasino, horseRace, risiko, roulette, rouletteView, rubbel, slotView, spin } from './casino';
import { drogenAus, nimmDroge, nuechtern, setDrogenAus } from './hinterzimmer';
import { buyLotto, lottoView, setLottoNotify, sweepLotto } from './lotto';
import { cancelPoker, createPoker, joinPoker, leavePoker, pokerAct, pokerList, pokerPlaying, pokerTick, pokerTicker, recoverPoker, setPokerNotify, startPokerNow } from './poker';
import { buy, equip, owns } from './shop';
import { GAME_ICON, GAME_NAME, connectedChange, createTable, openTables, setTableEmit, sweepTables, tableByCode, tableOf, watchedBy } from './spieltische';
import { placeBet, recoverWetten, wettbuero } from './wetten';
import { callHappy, happyFactor, happyNow, happyView } from './happyhour';
import { forgetPush, hasPush, notify, prefsOf, publicKey as pushKey, setPrefs as setPushPrefs, subscribe as pushSubscribe, takeInbox, unsubscribe as pushUnsubscribe } from './push';
import { blockDm, dmThread, dmUnread, dmView, readDm, sendDm } from './dms';
import { cancelTurnier, createTurnier, joinTurnier, leaveTurnier, setLeberschussTourney, setTurnierNotify, startTurnierNow, sweepTurniere, turnierTicker, turniereView, watchTurnier } from './turnier';
import { buyGuest, buyUpgrade, collect, serve, startShift, tresenView } from './tresen';
import { bottle, brauView, brew, buyKessel, dump } from './brauerei';
import { boerseView, kaufen, verkaufen } from './boerse';
import { kellerView, leuchten } from './keller';
import { fliegen, geist, kaufeRakete, kaufeUboot, kaufeZeitmaschine, rennStart, rennZiel, rennenView, tauchen, zeitreise } from './weltraum';
import { katzeNaechste, streicheln } from './katze';
import { setWetter, wetterWahl } from './wetter';
import { barAendern, barBesuch, barEroeffnen, barListe, dekoKaufen, prost } from './meinekneipe';
import { answerQuiz, forgetQuiz, quizView, settle as settleQuiz, startQuiz } from './quiz';
import { answerHeist, hitBrawl, hitHunt, klauOpen, klauView, setBounty, setKlauEmit, startBrawl, startHeist, startHunt, sweep as sweepKlau, wantedList } from './klau';
import { deleteSupport, inbox, isAdmin, adminId, markRead, mySupport, replySupport, sendSupport, supportNew, unread, unreadCount } from './support';
import {
  abstimmen, answerRequest, audience, ausgeben, cancelRequest, createTisch, dissolveTisch, editTisch, einzahlen, kickMember, leaveTisch, myTisch, pendingOf, setRole,
  adminKasse, adminTische, answerFehde, cancelFehde, challengeFehde, sweepFehden, inviteGameName, inviteTisch, requestJoin, sendTischChat, setTischOnline, tischBoard, tischOf, tischPage,
} from './stammtische';
import { TableGame } from '../shared/korken';
import { addInvite, clearInvites, dismissInvite, invitesOf, invitesUnread, markInvitesSeen } from './invites';
import type { TickerView } from '../shared/events';

const PORT = Number(process.env.PORT) || 3001;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const app = express();
const server = http.createServer(app);
// Nachrichten ab 1 KB gepackt verschicken: Spielstand und Schuss-Animationen schrumpfen so auf einen Bruchteil.
const io = new Server(server, {
  cors: { origin: true },
  perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 6, memLevel: 7 } },
});

console.log(`Daten der Kneipe liegen in: ${DATA_DIR}`);
app.disable('x-powered-by');
app.get('/api/leaderboard', (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.type('json').send(leaderboardJson()); });

// ---------------------------------------------------------------- Konten
// Der Anmelde-Schlüssel kommt im Header (Authorization: Bearer …), nie in der Adresse.
const tokenOf = (req: express.Request) => String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
type Handler = (req: express.Request, a: Account) => unknown;
/** Antwortet mit JSON; Fehler als { error }. auth = Anmeldung nötig. */
const api = (fn: Handler, auth = true) => async (req: express.Request, res: express.Response) => {
  try {
    const a = byToken(tokenOf(req));
    if (auth && !a) return res.status(401).json({ error: 'Bitte melde dich an.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json((await fn(req, a as Account)) ?? { ok: true });
  } catch (e) {
    if (e instanceof AuthError) return res.status(400).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Unerwarteter Fehler.' });
  }
};
const json = express.json({ limit: '4kb' });
/** Eigenes Konto für den Browser – mit Betreiber-Kennzeichen fürs Support-Postfach und dem eigenen Stammtisch. */
const meView = (a: Account) => ({ ...view(a), ...(isAdmin(a) ? { admin: true } : {}), ...myTisch(a), klauOpen: klauOpen(a), dmUnread: dmUnread(a), invUnread: invitesUnread(a.id, inviteAlive), supportNew: supportNew(a.id) });
// Bremse gegen Passwort-Raten und Massen-Anmeldungen (pro IP, im Speicher)
const tries = new Map<string, { n: number; until: number }>();
function tooMany(key: string, max: number, windowMs: number) {
  const now = Date.now();
  let t = tries.get(key);
  if (!t || t.until < now) tries.set(key, (t = { n: 0, until: now + windowMs }));
  return ++t.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, t] of tries) if (t.until < now) tries.delete(k); }, 60_000).unref();
app.post('/api/register', json, api(async (req) => {
  if (tooMany(`reg:${req.ip}`, 10, 60 * 60_000)) throw new AuthError('Zu viele neue Konten von hier – versuch es später nochmal.');
  const r = await register(req.body?.name, req.body?.password); return { token: r.token, account: meView(r.account) }; }, false));
app.post('/api/login', json, api(async (req) => {
  if (tooMany(`login:${req.ip}`, 30, 10 * 60_000)) throw new AuthError('Zu viele Anmeldeversuche – warte ein paar Minuten.');
  const r = await login(req.body?.name, req.body?.password); return { token: r.token, account: meView(r.account) }; }, false));
// Die Verbindung dieses Geräts meldet sich danach selbst ab (andere Geräte bleiben angemeldet)
app.post('/api/logout', json, api((req, a) => { logout(a, tokenOf(req)); }));
app.get('/api/me', api((_req, a) => meView(a)));

// ---------------------------------------------------------------- Support: Hilfe und Vorschläge
// Schreiben: jedes Konto. Lesen, als gelesen markieren, löschen: nur der Betreiber (siehe server/support.ts).
const pushSupport = () => { const id = adminId(); if (id) sockets.get(id)?.forEach((s) => s.emit('support', { unread: unreadCount() })); };
app.post('/api/support', json, api((req, a) => { sendSupport(a, req.body?.kind, req.body?.text); pushSupport(); return { ok: true }; }));
app.get('/api/support', api((_req, a) => inbox(a)));
app.get('/api/support/unread', api((_req, a) => unread(a)));
app.post('/api/support/read', json, api((req, a) => { markRead(a, req.body?.id, req.body?.read !== false); pushSupport(); return inbox(a); }));
app.get('/api/support/mine', api((_req, a) => mySupport(a)));
// Wirt antwortet: Absender bekommt sofort einen Hinweis (und eine Mitteilung aufs Handy, wenn die Kneipe gerade zu ist)
app.post('/api/support/reply', json, api((req, a) => {
  const r = replySupport(a, req.body?.id, req.body?.text);
  const what = r.kind === 'hilfe' ? 'deine Hilfe-Anfrage' : 'deinen Vorschlag';
  emitTo(r.to, 'notice', { text: `💬 Der Wirt hat auf ${what} geantwortet – unter „Hilfe & Vorschläge“.` });
  emitTo(r.to, 'supportReply');
  if (!seenNow(r.to)) notify(r.to, 'dm', { title: '💬 Antwort vom Wirt', body: `Auf ${what}: ${String(req.body?.text ?? '').slice(0, 140)}`, tag: 'support', url: '/?go=support' });
  return inbox(a);
}));
app.post('/api/support/delete', json, api((req, a) => { deleteSupport(a, req.body?.id); pushSupport(); return inbox(a); }));
app.post('/api/me/name', json, api((req, a) => { rename(a, req.body?.name); pushFriends(a); return meView(a); }));
app.post('/api/me/password', json, api(async (req, a) => { await changePassword(a, tokenOf(req), req.body?.current, req.body?.next); forgetPush(a.id); return meView(a); }));
app.post('/api/me/look', json, api((req, a) => { setLook(a, req.body ?? {}); return meView(a); }));
// ---- Betreiber (Hendrik): Korken an Konten und Stammtisch-Kassen vergeben ----
const adminOnly = (a: Account) => { if (!isAdmin(a)) throw new AuthError('Das darf nur der Betreiber.'); };
app.get('/api/admin', api((_req, a) => { adminOnly(a); return { names: allNames(), tische: adminTische() }; }));
app.post('/api/admin/korken', json, api((req, a) => {
  adminOnly(a);
  const who = findByName(String(req.body?.name ?? ''));
  if (!who) throw new AuthError('Dieses Konto gibt es nicht.');
  const n = Math.floor(Number(req.body?.amount));
  if (!(n >= 1 && n <= 100_000)) throw new AuthError('Bitte 1 bis 100.000 Korken.');
  addKorken(who, n, `🎁 Geschenk vom Wirt: +${n} Korken`);
  return { ok: true, name: who.name, korken: who.korken, me: meView(a) };
}));
app.post('/api/admin/kasse', json, api((req, a) => {
  adminOnly(a);
  const t = adminKasse(req.body?.tisch, req.body?.amount);
  pushTisch(audience(t));
  return { ok: true, name: t.name, kasse: t.kasse, tische: adminTische() };
}));
// ---- Klauen und Schlägerei ----
app.get('/api/klau', api((_req, a) => klauView(a)));
app.post('/api/klau/start', json, api((req, a) => ({ heist: startHeist(a, req.body?.kind, req.body?.target), view: klauView(a) })));
app.post('/api/klau/answer', json, api((req, a) => answerHeist(a, req.body?.id, req.body?.answer)));
app.post('/api/klau/brawl', json, api((req, a) => startBrawl(a, req.body?.id)));
app.post('/api/klau/brawl/hit', json, api((req, a) => hitBrawl(a, req.body?.id, req.body?.times)));
app.post('/api/klau/kopfgeld', json, api((req, a) => setBounty(a, req.body?.id, req.body?.amount)));
app.post('/api/klau/jagd', json, api((req, a) => startHunt(a, req.body?.id)));
app.post('/api/klau/jagd/hit', json, api((req, a) => hitHunt(a, req.body?.id, req.body?.times)));
// Meistgesucht steht für alle auf der Startseite (ohne Anmeldung)
app.get('/api/meistgesucht', (_req, res) => { res.json(wantedList()); });
app.post('/api/me/sips', json, api((req, a) => { setSipsPerBeer(a, req.body?.sips); return meView(a); }));
app.post('/api/me/avatar', express.json({ limit: '400kb' }), api((req, a) => { setAvatar(a, req.body?.image); pushFriends(a); return meView(a); }));
app.delete('/api/me/avatar', api((_req, a) => { removeAvatar(a); pushFriends(a); return meView(a); }));
app.get('/api/avatar/:id', (req, res) => {
  const f = avatarFile(String(req.params.id));
  if (!f) return res.status(404).end();
  res.setHeader('Content-Type', f.type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); // Adresse enthält die Version
  fs.createReadStream(f.file).pipe(res);
});

// ---------------------------------------------------------------- Freunde
const online = (id: string) => (sockets.get(id)?.size ?? 0) > 0;
const fview = (a: Account) => friendsView(a, online, woOf);
app.get('/api/friends', api((_req, a) => fview(a)));
app.post('/api/friends/request', json, api((req, a) => { const o = friendRequest(a, req.body?.name); pushFriends(a); pushFriends(o); return fview(a); }));
app.post('/api/friends/accept', json, api((req, a) => { const o = acceptFriend(a, req.body?.id); pushFriends(a); pushFriends(o); return fview(a); }));
app.post('/api/friends/remove', json, api((req, a) => { const o = byId(String(req.body?.id)); removeFriend(a, req.body?.id); pushFriends(a); if (o) pushFriends(o); return fview(a); }));

// ---------------------------------------------------------------- Stammtische
// Gründen, Beitrittsanfrage (der Wirt bestätigt), Chat, Verlassen. Wer betroffen ist, bekommt „tisch“ und lädt neu.
function pushTisch(ids: Iterable<string>, msg?: TischChatMsg) {
  for (const id of new Set(ids)) sockets.get(id)?.forEach((s) => s.emit('tisch', msg ? { chat: msg } : {}));
}
/** Der Stammtisch steht am Namen: Freundeslisten der Betroffenen neu laden lassen. */
const pushLabels = (ids: Iterable<string>) => { for (const id of new Set(ids)) { const o = byId(id); if (o) pushFriends(o); } };
const tischView = (a: Account) => tischPage(a, online);
app.get('/api/tische', api((_req, a) => tischView(a)));
app.get('/api/tische/rangliste', (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.json(tischBoard()); });
app.post('/api/tische/create', json, api((req, a) => {
  const old = pendingOf(a.id);
  createTisch(a, req.body?.name, req.body?.icon);
  pushTisch([a.id, ...audience(old)]); pushLabels([a.id]);
  return tischView(a);
}));
app.post('/api/tische/request', json, api((req, a) => {
  const r = requestJoin(a, req.body?.id);
  pushTisch([...audience(r.tisch), ...audience(r.dropped)]);
  return tischView(a);
}));
app.post('/api/tische/cancel', json, api((_req, a) => { const t = cancelRequest(a); pushTisch([a.id, ...audience(t)]); return tischView(a); }));
app.post('/api/tische/answer', json, api((req, a) => {
  const accept = req.body?.accept === true;
  const r = answerRequest(a, req.body?.id, accept);
  pushTisch([...audience(r.tisch), r.other]);
  if (accept) pushLabels([r.other]);
  return tischView(a);
}));
app.post('/api/tische/kick', json, api((req, a) => { const r = kickMember(a, req.body?.id); pushTisch([...audience(r.tisch), r.other]); pushLabels([r.other]); return tischView(a); }));
app.post('/api/tische/rolle', json, api((req, a) => { const r = setRole(a, req.body?.id, req.body?.role); pushTisch(audience(r.tisch)); return tischView(a); }));
app.post('/api/tische/leave', json, api((_req, a) => { const t = leaveTisch(a); pushTisch([a.id, ...audience(t)]); pushLabels([a.id]); return tischView(a); }));
app.post('/api/tische/dissolve', json, api((_req, a) => { const t = dissolveTisch(a); pushTisch(audience(t)); pushLabels(t.members); return tischView(a); }));
app.post('/api/tische/edit', json, api((req, a) => { const t = editTisch(a, req.body?.name, req.body?.icon); pushTisch(audience(t)); pushLabels(t.members); return tischView(a); }));
app.post('/api/tische/chat', json, api((req, a) => {
  const r = sendTischChat(a, req.body?.text);
  pushTisch(r.tisch.members, r.msg);
  for (const id of r.tisch.members) if (id !== a.id && !seenNow(id)) notify(id, 'tisch', { title: `${r.tisch.icon} ${r.tisch.name}`, body: `${a.name}: ${r.msg.text}`.slice(0, 160), tag: 'tisch', url: '/?go=tische' });
  return { ok: true };
}));
// Mitteilungen aufs Handy: Schlüssel, an-/abmelden, was gemeldet wird; der Service Worker holt sie unter inbox ab
app.get('/api/push/key', api(() => ({ key: pushKey() }), false));
app.post('/api/push/state', json, api((req, a) => ({ on: hasPush(a.id, req.body?.endpoint), prefs: prefsOf(a.id) })));
app.post('/api/push/subscribe', json, api((req, a) => ({ on: true, prefs: pushSubscribe(a, req.body?.endpoint) })));
app.post('/api/push/unsubscribe', json, api((req, a) => { pushUnsubscribe(a, req.body?.endpoint); return { on: false, prefs: prefsOf(a.id) }; }));
app.post('/api/push/prefs', json, api((req, a) => ({ on: hasPush(a.id, req.body?.endpoint), prefs: setPushPrefs(a, req.body ?? {}) })));
app.get('/api/push/inbox', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json(takeInbox(req.query.e)); });
// Stammtisch-Kasse: einzahlen (jedes Mitglied), ausgeben (Wirt; ab 500 Korken stimmt der Stammtisch ab), abstimmen
app.post('/api/tische/einzahlen', json, api((req, a) => { const t = einzahlen(a, req.body?.amount); pushTisch(t.members); return tischView(a); }));
app.post('/api/tische/ausgeben', json, api((req, a) => { const r = ausgeben(a, req.body?.action); pushTisch(r.tisch.members); pushLabels(r.tisch.members); return { ...tischView(a), vote: r.vote }; }));
app.post('/api/tische/fehde', json, api((req, a) => { const r = challengeFehde(a, req.body?.target, req.body?.stake, req.body?.hours); pushTisch([...r.tisch.members, ...r.other.members]); return tischView(a); }));
app.post('/api/tische/fehde/antwort', json, api((req, a) => { const r = answerFehde(a, req.body?.id, req.body?.ja === true); pushTisch([...r.tisch.members, ...(r.other?.members ?? [])]); return tischView(a); }));
app.post('/api/tische/fehde/zurueck', json, api((_req, a) => { const r = cancelFehde(a); pushTisch([...r.tisch.members, ...(r.other?.members ?? [])]); return tischView(a); }));
app.post('/api/tische/abstimmen', json, api((req, a) => { const t = abstimmen(a, req.body?.id, req.body?.ja === true); pushTisch(t.members); pushLabels(t.members); return tischView(a); }));

// ---------------------------------------------------------------- Korken: Bonus, Shop, Automaten
// Korken gibt es nur im Spiel – nie für Geld, nie zum Auszahlen. Alle Ergebnisse würfelt der Server aus.
app.post('/api/korken/bonus', json, api((_req, a) => { claimBonus(a, happyFactor()); return meView(a); }));
// Leiste ganz oben: Happy Hour und das nächste Kneipen-Turnier (ohne Anmeldung lesbar)
app.get('/api/ticker', api((_req, a) => tickerFor(a ?? null), false));
// Eigenes Konto auf Anfang (nur der Betreiber, nur sich selbst): Admin-Rechte hängen an Name + ID und bleiben
app.post('/api/admin/reset-self', json, api((_req, a) => {
  adminOnly(a);
  if (tableOf(a.id)) throw new AuthError('Steh erst vom Spieltisch auf.');
  if (pendingOf(a.id)) { const t = cancelRequest(a); pushTisch([a.id, ...audience(t)]); }
  if (myTisch(a).tisch) { const t = leaveTisch(a); pushTisch([a.id, ...audience(t)]); pushLabels([a.id]); }
  if (a.avatar) removeAvatar(a);
  resetProgress(a);
  forgetQuiz(a.id);
  forgetCasino(a.id);
  emitTo(a.id, 'korken', { korken: a.korken, delta: 0, why: '' });
  return meView(a);
}));
app.post('/api/admin/happy', json, api((req, a) => { adminOnly(a); const v = callHappy(req.body?.minutes); pushTicker(); return v; }));
// Private Nachrichten: Postfach, Gespräch, schreiben, gelesen, blockieren
app.get('/api/dm', api((_req, a) => dmView(a)));
app.get('/api/dm/:id', api((req, a) => { const t = dmThread(a, req.params.id); if (t.msgs.length) emitTo(t.with, 'dmSeen', { by: a.id, upTo: t.msgs[t.msgs.length - 1].id }); return t; }));
app.post('/api/dm/send', json, api((req, a) => {
  const { to, msg } = sendDm(a, req.body?.to, req.body?.text);
  emitTo(to.id, 'dm', { with: a.id, msg, name: a.name, avatar: avatarUrl(a) });
  if (!seenNow(to.id)) notify(to.id, 'dm', { title: `✉️ ${a.name}`, body: msg.text.slice(0, 160), tag: `dm-${a.id}`, url: `/?go=nachrichten&mit=${a.id}` });
  emitTo(a.id, 'dm', { with: to.id, msg, name: to.name, avatar: avatarUrl(to) });
  return { with: to.id, msg };
}));
// Wettbüro im Hinterzimmer: alle laufenden Wetten (Spiele, Turniere, Fehden) und wetten
recoverWetten();
app.get('/api/wettbuero', api((_req, a) => ({ list: wettbuero(a.id) })));
app.post('/api/wettbuero/bet', json, api((req, a) => { placeBet(a, String(req.body?.key ?? ''), String(req.body?.option ?? ''), req.body?.amount); return { list: wettbuero(a.id), korken: a.korken }; }));
// Einladungen-Ordner: ansehen (gilt als gelesen), einzelne wegwerfen, alle wegwerfen
app.get('/api/invites', api((_req, a) => { const list = invitesOf(a.id, inviteAlive); markInvitesSeen(a.id); return { list }; }));
app.post('/api/invites/dismiss', json, api((req, a) => { dismissInvite(a.id, req.body?.id, req.body?.code); return { list: invitesOf(a.id, inviteAlive) }; }));
app.post('/api/invites/clear', json, api((_req, a) => { clearInvites(a.id); return { list: [] }; }));
app.post('/api/dm/read', json, api((req, a) => { const r = readDm(a, req.body?.with); emitTo(r.seenBy, 'dmSeen', { by: a.id, upTo: r.upTo }); return r; }));
app.post('/api/dm/block', json, api((req, a) => { blockDm(a, req.body?.with, req.body?.on === true); return dmView(a); }));
// Kneipen-Turnier: planen (nur Betreiber), anmelden, zuschauen
app.get('/api/turnier', api((_req, a) => turniereView(a ?? null), false));
app.post('/api/turnier/join', json, api((req, a) => { joinTurnier(a, req.body?.id); return turniereView(a); }));
app.post('/api/turnier/leave', json, api((req, a) => { leaveTurnier(a, req.body?.id); return turniereView(a); }));
app.post('/api/turnier/watch', json, api((req, a) => { watchTurnier(a, req.body?.id); return turniereView(a); }));
app.post('/api/admin/turnier', json, api((req, a) => { adminOnly(a); createTurnier(req.body ?? {}); return turniereView(a); }));
app.post('/api/admin/turnier/cancel', json, api((req, a) => { adminOnly(a); cancelTurnier(req.body?.id); return turniereView(a); }));
app.post('/api/admin/turnier/start', json, api((req, a) => { adminOnly(a); startTurnierNow(req.body?.id); return turniereView(a); }));
// Poker-Abend: Betreiber plant, alle melden sich an und spielen
const pokerOut = (a: Account | null) => ({ list: pokerList(a) });
app.get('/api/poker', api((_req, a) => pokerOut(a ?? null), false));
app.post('/api/poker/join', json, api((req, a) => { joinPoker(a, req.body?.id); return { ...pokerOut(a), me: meView(a) }; }));
app.post('/api/poker/leave', json, api((req, a) => { leavePoker(a, req.body?.id); return { ...pokerOut(a), me: meView(a) }; }));
app.post('/api/poker/act', json, api((req, a) => { pokerAct(a, req.body?.id, req.body?.action, req.body?.amount); return pokerOut(a); }));
app.post('/api/admin/poker', json, api((req, a) => { adminOnly(a); createPoker(req.body ?? {}); return pokerOut(a); }));
app.post('/api/admin/poker/cancel', json, api((req, a) => { adminOnly(a); cancelPoker(req.body?.id); return pokerOut(a); }));
app.post('/api/admin/poker/start', json, api((req, a) => { adminOnly(a); startPokerNow(req.body?.id); return pokerOut(a); }));
app.post('/api/shop/buy', json, api((req, a) => { buy(a, req.body?.id); pushFriends(a); return meView(a); }));
app.post('/api/shop/equip', json, api((req, a) => { equip(a, req.body ?? {}); pushFriends(a); return meView(a); }));
app.get('/api/slots', api((_req, a) => slotView(a)));
app.post('/api/slots/spin', json, api((req, a) => ({ ...spin(a, req.body?.bet, req.body?.lines), me: meView(a) })));
app.post('/api/slots/risiko', json, api((req, a) => ({ ...risiko(a, req.body?.choice), me: meView(a) })));
app.post('/api/slots/collect', json, api((_req, a) => collectRisk(a)));
app.get('/api/roulette', api((_req, a) => rouletteView(a)));
app.post('/api/roulette/spin', json, api((req, a) => ({ ...roulette(a, req.body?.bets), me: meView(a) })));
// Glücksspiel: Kneipen-Lotto, Rubbellose, Pferderennen (Automat)
app.get('/api/lotto', api((_req, a) => lottoView(a)));
app.post('/api/lotto/buy', json, api((req, a) => ({ ...buyLotto(a, req.body?.nums), me: meView(a) })));
app.post('/api/rubbel/buy', json, api((req, a) => ({ ...rubbel(a, req.body?.id), me: meView(a) })));
// Hinterzimmer: Drogen (virtuell)
app.post('/api/hinterzimmer/nimm', json, api((req, a) => { nimmDroge(a, req.body?.id); return meView(a); }));
// Betreiber: eigene Wirkung sofort beenden, Drogen für alle ab- oder anschalten
app.post('/api/hinterzimmer/nuechtern', json, api((_req, a) => { adminOnly(a); nuechtern(a); return meView(a); }));
app.post('/api/admin/wetter', json, api((req, a) => { adminOnly(a); const w = setWetter(req.body?.id, req.body?.stunden); pushTicker(); return { wetter: w }; }));
app.post('/api/admin/drogen', json, api((req, a) => { adminOnly(a); setDrogenAus(!!req.body?.aus); pushTicker(); return { aus: drogenAus() }; }));
app.post('/api/pferde/race', json, api((req, a) => ({ ...horseRace(a, req.body?.horse, req.body?.bet), me: meView(a) })));
app.get('/api/blackjack', api((_req, a) => ({ hand: blackjackState(a) })));
app.post('/api/blackjack/deal', json, api((req, a) => ({ hand: bjDeal(a, req.body?.bet), me: meView(a) })));
app.post('/api/blackjack/hit', json, api((_req, a) => ({ hand: bjHit(a), me: meView(a) })));
app.post('/api/blackjack/stand', json, api((_req, a) => ({ hand: bjStand(a), me: meView(a) })));
app.post('/api/blackjack/double', json, api((_req, a) => ({ hand: bjDouble(a), me: meView(a) })));

// ---------------------------------------------------------------- Tresen (Zapfmeister)
app.get('/api/tresen', api((_req, a) => tresenView(a)));
app.post('/api/tresen/guest', json, api((req, a) => { buyGuest(a, req.body?.id); return tresenView(a); }));
app.post('/api/tresen/upgrade', json, api((req, a) => { buyUpgrade(a, req.body?.id); return tresenView(a); }));
app.post('/api/tresen/collect', json, api((_req, a) => ({ got: collect(a), view: tresenView(a) })));
app.post('/api/tresen/shift', json, api((_req, a) => startShift(a)));
app.post('/api/tresen/serve', json, api((req, a) => serve(a, req.body?.shift, req.body?.order, req.body?.quality)));
// Hausbrauerei
app.get('/api/brauerei', api((_req, a) => brauView(a)));
app.post('/api/brauerei/brew', json, api((req, a) => ({ view: brew(a, req.body ?? {}), me: meView(a) })));
app.post('/api/brauerei/bottle', json, api((req, a) => ({ ...bottle(a, req.body?.slot, req.body?.mode), me: meView(a) })));
app.post('/api/brauerei/dump', json, api((req, a) => ({ view: dump(a, req.body?.slot), me: meView(a) })));
app.post('/api/brauerei/kessel', json, api((_req, a) => ({ view: buyKessel(a), me: meView(a) })));
// Kneipenbörse
app.get('/api/boerse', api((_req, a) => boerseView(a)));
app.post('/api/boerse/kaufen', json, api((req, a) => ({ view: kaufen(a, req.body?.id, req.body?.n), me: meView(a) })));
app.post('/api/boerse/verkaufen', json, api((req, a) => ({ view: verkaufen(a, req.body?.id, req.body?.n), me: meView(a) })));
// Keller
app.get('/api/keller', api((_req, a) => kellerView(a)));
app.post('/api/keller/leuchten', json, api((req, a) => ({ ...leuchten(a, req.body?.spot), me: meView(a) })));
// Rakete (Mond, Mars) und Parkplatz-Rennen
app.post('/api/rakete/kaufen', json, api((_req, a) => { kaufeRakete(a); return { me: meView(a) }; }));
app.post('/api/rakete/fliegen', json, api((req, a) => { fliegen(a, req.body?.ort); return { me: meView(a) }; }));
// U-Boot (Meeresgrund) und Zeitmaschine im Keller (1985)
app.post('/api/uboot/kaufen', json, api((_req, a) => { kaufeUboot(a); return { me: meView(a) }; }));
app.post('/api/uboot/tauchen', json, api((req, a) => { tauchen(a, req.body?.ab); return { me: meView(a) }; }));
app.post('/api/zeitmaschine/kaufen', json, api((_req, a) => { kaufeZeitmaschine(a); return { me: meView(a) }; }));
app.post('/api/zeitmaschine/reisen', json, api((req, a) => { zeitreise(a, req.body?.nach1985); return { me: meView(a) }; }));
// Kneipenkatze
app.get('/api/katze', api((_req, a) => ({ katze: katzeNaechste(a) })));
app.post('/api/katze/streicheln', json, api((req, a) => ({ ...streicheln(a, req.body?.token), me: meView(a) })));
// Eigene Kneipe
app.get('/api/bar', api((_req, a) => barListe(a, online)));
app.post('/api/bar/eroeffnen', json, api((req, a) => { barEroeffnen(a, req.body?.name); return { ...barListe(a, online), me: meView(a) }; }));
app.post('/api/bar/deko', json, api((req, a) => { dekoKaufen(a, req.body?.id); return { ...barListe(a, online), me: meView(a) }; }));
app.post('/api/bar/aendern', json, api((req, a) => { barAendern(a, req.body ?? {}); return { ...barListe(a, online), me: meView(a) }; }));
app.post('/api/bar/besuch', json, api((req, a) => barBesuch(a, req.body?.id)));
app.post('/api/bar/prost', json, api((req, a) => prost(a, req.body?.id, req.body?.spruch)));
app.get('/api/rennen', api((_req, a) => rennenView(a)));
app.post('/api/rennen/geist', json, api((req, a) => geist(a, req.body?.id)));
app.post('/api/rennen/start', json, api((req, a) => ({ ...rennStart(a, req.body ?? {}), me: meView(a) })));
app.post('/api/rennen/ziel', express.json({ limit: '200kb' }), api((req, a) => ({ ...rennZiel(a, req.body ?? {}), me: meView(a) })));

// ---------------------------------------------------------------- Kneipenquiz
app.get('/api/quiz', api((_req, a) => quizView(a)));
app.post('/api/quiz/start', json, api((_req, a) => startQuiz(a)));
app.post('/api/quiz/answer', json, api((req, a) => answerQuiz(a, req.body?.n, req.body?.choice)));
setInterval(() => { try { settleQuiz(); } catch (e) { console.error(e); } }, 5 * 60_000).unref();

// ---------------------------------------------------------------- Offene Lobbys
/** Offene, öffentliche Lobbys. */
const openRooms = () => [...rooms.values()].filter((r) => !r.solo && r.phase === 'lobby' && r.settings.public && r.connectedCount > 0).map((r) => r.info()).slice(0, 50);
app.get('/api/rooms', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(openRooms());
});

const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  // Gepackt ausliefern: über langsame Tunnel lädt das Spiel so ein Vielfaches schneller.
  // Die Dateien unter /assets haben einen Hash im Namen und dürfen dauerhaft im Browser bleiben.
  const assets = path.join(dist, 'assets');
  // Brotli (kleiner) für Browser, die es können, sonst Gzip. Jede Datei wird nur einmal gepackt.
  const packed = new Map<string, Buffer>();
  const forever = 'public, max-age=31536000, immutable';
  app.use('/assets', (req, res, next) => {
    if (!/\.(js|css|svg|json)$/.test(req.path)) return next();
    const accept = String(req.headers['accept-encoding'] ?? '');
    const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    if (!enc) return next();
    const file = path.join(assets, path.normalize(req.path));
    if (!file.startsWith(assets + path.sep)) return next();
    const key = `${enc}:${file}`;
    let body = packed.get(key);
    if (!body) {
      if (!fs.existsSync(file)) return next();
      const raw = fs.readFileSync(file);
      body = enc === 'br'
        ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
        : zlib.gzipSync(raw, { level: 9 });
      packed.set(key, body);
    }
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('Cache-Control', forever);
    res.type(path.extname(file));
    res.end(body);
  });
  // Alles andere (index.html, sw.js, Manifest, Icon) nie zwischenspeichern: Nach einem Update holt jeder Browser
  // sofort den neuen Stand. Die Dateien unter /assets bekommen bei jedem Build neue Namen, sind also nie veraltet.
  const fresh = (res: express.Response) => { res.setHeader('Cache-Control', 'no-store, max-age=0'); res.setHeader('Pragma', 'no-cache'); res.setHeader('Expires', '0'); };
  app.use(express.static(dist, { etag: false, lastModified: false, setHeaders: (res, p) => { if (p.startsWith(assets + path.sep)) res.setHeader('Cache-Control', forever); else fresh(res); } }));
  app.get(/^\/(?!api|socket\.io).*/, (_req, res) => { fresh(res); res.sendFile(path.join(dist, 'index.html'), { etag: false, lastModified: false }); });
}

const rooms = new Map<string, Room>();
/** Socket.IO-Raum aller, die gerade die Lobby-Liste ansehen (Raum-Codes sind Großbuchstaben, keine Verwechslung). */
const ROOMLIST = 'roomlist';
/** Verbindungen pro Konto (für „online“ in der Freundesliste und Einladungen). */
const sockets = new Map<string, Set<Socket>>();
/** Freundesliste hat sich geändert: Konto und seine Freunde neu laden lassen. */
function pushFriends(a: Account) {
  for (const id of [a.id, ...a.friends]) sockets.get(id)?.forEach((s) => s.emit('friends'));
}
const emitTo = (id: string, ev: string, payload?: unknown) => sockets.get(id)?.forEach((s) => s.emit(ev, payload));
/** Hat das Konto die Kneipe gerade irgendwo sichtbar offen? (Dann reicht der Hinweis in der Seite, keine Handy-Mitteilung.) */
const seenNow = (id: string) => [...(sockets.get(id) ?? [])].some((s) => !s.data.hidden);
/** Lohnt eine Einladung noch? Raum / Spieltisch gibt es noch und er wartet auf Leute. */
function inviteAlive(code: string, game?: TableGame): boolean {
  if (game) return tableByCode(code)?.phase === 'lobby';
  const r = rooms.get(code);
  return !!r && !r.solo && r.phase === 'lobby';
}
/**
 * Einladung zustellen: in den Einladungen-Ordner (auch offline), live als Fenster und – wenn die Kneipe gerade
 * nicht offen ist – als Mitteilung aufs Handy. Gibt zurück, ob der Eingeladene gerade online ist.
 */
function deliverInvite(to: string, from: Account, code: string, game?: TableGame, via?: string): boolean {
  const inv = addInvite(to, from.id, code, game, via);
  if (!inv) return false;
  emitTo(to, 'invited', inv);
  if (!seenNow(to)) notify(to, 'invite', { title: `📨 Einladung von ${from.name}`, body: `${via ? `An den Stammtisch ${via}: ` : ''}${inviteGameName(game)} – komm an den Tisch ${code}!`, tag: `inv-${code}`, url: '/?go=einladungen' });
  return online(to);
}
/** Online/offline an Freunde und Leute vom eigenen Stammtisch (die Seiten tauschen nur den Punkt aus). */
function presence(a: Account, on: boolean) {
  const ids = new Set([...a.friends, ...(tischOf(a.id)?.members ?? [])]);
  ids.delete(a.id);
  const msg = { id: a.id, on, seen: on ? undefined : a.lastSeen, wo: on ? woOf(a.id) : undefined };
  for (const id of ids) emitTo(id, 'presence', msg);
}

// ---------------------------------------------------------------- Wo ist wer? (Freundesliste)
/** Seiten der App → was Freunde sehen. Spiele erkennt der Server selbst (Raum, Spieltisch, Poker). */
const ROUTE_WO: Record<string, string> = {
  automaten: '🎰 an den Automaten', slots: '🎰 an den Automaten', blackjack: '🃏 beim Blackjack', roulette: '🎡 beim Roulette', pferde: '🏇 beim Pferderennen',
  lotto: '🍀 beim Kneipen-Lotto', rubbel: '🎟️ beim Rubbeln', tresen: '🍺 am Zapfhahn', brauerei: '🛢️ in der Brauerei', boerse: '📈 an der Kneipenbörse', keller: '🔦 im Keller', rakete: '🚀 an der Rakete', parkplatz: '🏎️ auf dem Parkplatz', hafen: '⚓ am Hafen', meinekneipe: '🏠 in der eigenen Kneipe', quiz: '🧠 beim Kneipenquiz',
  practice: '🍺 übt Leberschuss', drinks: '🍺 übt Trinkspiele', poker: '🃏 am Pokertisch', wettbuero: '🎟️ im Wettbüro', klau: '🦹 beim Klauen',
  turnier: '🏆 beim Turnier', tische: '🍻 am Stammtisch', nachrichten: '✉️ schreibt Nachrichten', shop: '🛒 im Korken-Shop', leaderboard: '🏆 schaut die Rangliste an',
};
function woOf(id: string): string | undefined {
  if (!online(id)) return undefined;
  for (const r of rooms.values()) {
    if (!r.players.some((p) => p.accountId === id && p.connected && !p.bot && !p.twinOf)) continue;
    if (r.phase === 'lobby') return '🍺 Leberschuss · wartet in der Lobby';
    return r.solo ? '🍺 spielt Leberschuss gegen Bots' : '🍺 spielt Leberschuss';
  }
  const t = tableOf(id);
  if (t) {
    const g = GAME_NAME[t.game], i = GAME_ICON[t.game];
    if (t.phase === 'lobby') return `${i} ${g} · wartet am Tisch`;
    if (t.phase === 'play') return `${i} spielt ${g}${t.solo && t.players.some((p) => p.bot) ? ' gegen Bots' : ''}`;
  }
  if (pokerPlaying(id)) return '🃏 spielt beim Poker-Abend';
  // Sonst: die zuletzt gemeldete Seite (mehrere Tabs → der neueste)
  let best: { at: number; r: string } | null = null;
  for (const s of sockets.get(id) ?? []) if (s.data.where && (!best || s.data.whereAt > best.at)) best = { at: s.data.whereAt, r: s.data.where };
  return ROUTE_WO[best?.r ?? ''] ?? '📋 im Menü';
}
/** Seite gewechselt: Freunde bekommen den neuen Ort (gebündelt, höchstens alle 0,8 s). */
const woTimers = new Map<string, NodeJS.Timeout>();
function woChanged(a: Account) {
  if (woTimers.has(a.id)) return;
  const t = setTimeout(() => { woTimers.delete(a.id); const o = byId(a.id); if (o && online(o.id)) presence(o, true); }, 800);
  t.unref?.();
  woTimers.set(a.id, t);
}
/** Leiste ganz oben hat sich geändert: alle Browser holen sie neu. */
/** Leiste oben hat sich geändert: gebündelt (mehrere Änderungen kurz hintereinander = ein Abruf je Client). */
let tickerTimer: NodeJS.Timeout | null = null;
function pushTicker() {
  if (tickerTimer) return;
  tickerTimer = setTimeout(() => { tickerTimer = null; io.emit('ticker'); }, 400);
}
function tickerFor(a: Account | null): TickerView { return { happy: happyView(), turnier: turnierTicker(a), poker: pokerTicker(a), drogenAus: drogenAus(), wetter: wetterWahl() }; }
setTurnierNotify({ emitTo, changed: pushTicker });
setLottoNotify((id, text) => emitTo(id, 'notice', { text }));
setPokerNotify({ emitTo, changed: pushTicker });
recoverPoker();
setInterval(() => { try { pokerTick(); } catch (e) { console.error(e); } }, 1000).unref();
// Leberschuss im Turnier: privater 1-gegen-1-Raum, nur die beiden Gegner bekommen Plätze
const roomMatch = (r: Room) => ({
  code: r.code,
  present: () => r.players.filter((p) => p.seat && !p.bot && !p.twinOf && p.connected && p.accountId).map((p) => p.accountId!),
  walkover: () => { r.walkover(); r.dispose(); rooms.delete(r.code); },
});
setLeberschussTourney({
  make: (name, ids, done, started) => {
    const code = newCode();
    const r = new Room(code, (ev, payload) => io.to(code).emit(ev, payload));
    r.settings = cleanSettings({ mode: '1v1', public: false });
    r.tourney = { name, allowed: ids, done, started };
    rooms.set(code, r);
    return roomMatch(r);
  },
  get: (code) => { const r = rooms.get(code); return r?.tourney ? roomMatch(r) : null; },
});
// Korken-Stand live in alle Browser des Kontos (z. B. wenn der Wirt eine Runde schmeißt)
// Stille Buchungen (Einsatz + Gewinn im selben Zug) werden zu einer Nachricht zusammengefasst
const quietKorken = new Map<string, { a: Account; delta: number }>();
setKorkenNotify((a, delta, why) => {
  if (why) return emitTo(a.id, 'korken', { korken: a.korken, delta, why });
  const q = quietKorken.get(a.id);
  if (q) { q.delta += delta; return; }
  quietKorken.set(a.id, { a, delta });
  queueMicrotask(() => {
    const x = quietKorken.get(a.id);
    quietKorken.delete(a.id);
    if (x) emitTo(a.id, 'korken', { korken: x.a.korken, delta: x.delta, why: '' });
  });
});
setTischOnline(online);
setTableEmit(emitTo);
setKlauEmit((ids, m) => { for (const id of new Set(ids)) { if (m.text) emitTo(id, 'klau', { text: m.text, chance: m.chance, gone: m.gone }); if (m.tisch) emitTo(id, 'tisch', {}); } });
/** Neon gibt es nur für Leute, die es im Korken-Shop gekauft haben. */
function checkTheme(a: Account | null, theme: unknown) {
  if (theme === 'neon' && !owns(a, 'theme-neon')) throw new GameError('Das Neon-Kellerbar-Theme gibt es im Korken-Shop.');
}


function newCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
}

const cleanName = (n: unknown) => String(n ?? '').trim().replace(/\s+/g, ' ').slice(0, 20);
type Ack = (res: { ok: boolean; error?: string; [k: string]: unknown }) => void;

io.on('connection', (socket: Socket) => {
  let room: Room | null = null;
  let me: ServerPlayer | null = null;
  let account: Account | null = null;

  const setAccount = (a: Account | null) => {
    if (account) {
      sockets.get(account.id)?.delete(socket);
      // Letzte Verbindung zu → offline: Freunde und Stammtisch sehen es sofort
      if (!online(account.id)) { touchSeen(account); pushFriends(account); presence(account, false); connectedChange(account.id, false); }
    }
    account = a;
    socket.data.accountId = a?.id ?? null;
    if (a) {
      if (!sockets.has(a.id)) sockets.set(a.id, new Set());
      const first = sockets.get(a.id)!.size === 0;
      sockets.get(a.id)!.add(socket);
      if (first) { pushFriends(a); presence(a, true); connectedChange(a.id, true); } // Freunde und Stammtisch sehen: jetzt online
    }
  };
  setAccount(byToken(socket.handshake.auth?.token));
  // Anmelden/Abmelden ohne neue Verbindung
  // Seite sichtbar oder im Hintergrund (Handy gesperrt, anderer Tab)?
  socket.on('vis', (v: unknown) => { socket.data.hidden = v === false; });
  // Welche Seite gerade offen ist (für „wo ist wer“ in der Freundesliste)
  socket.on('where', (r: unknown) => {
    const w = typeof r === 'string' ? r.slice(0, 24) : '';
    if (socket.data.where === w) return;
    socket.data.where = w;
    socket.data.whereAt = Date.now();
    if (account) woChanged(account);
  });
  socket.on('auth', (d: { token?: string }, ack?: Ack) => {
    setAccount(byToken(d?.token));
    ack?.({ ok: !!account });
  });
  /** Gültiges Konto dieser Verbindung (abgemeldet = null). */
  const acc = () => (account && socket.data.accountId === account.id && byId(account.id)) || null;

  // Freund in den eigenen Raum einladen
  // Lobby-Liste abonnieren (Online-Menü offen) oder abbestellen
  socket.on('watchRooms', (on: unknown) => {
    if (on === true) { socket.join(ROOMLIST); socket.emit('rooms', openRooms()); } else socket.leave(ROOMLIST);
  });

  // Freund einladen – auch offline: die Einladung wartet in seinem Einladungen-Ordner
  socket.on('invite', (d: { id?: string }, ack?: Ack) => {
    const a = acc(), friend = byId(String(d?.id ?? ''));
    if (!a || !friend || !areFriends(a, friend)) return ack?.({ ok: false, error: 'Nur Freunde kann man einladen.' });
    if (!room || room.solo) return ack?.({ ok: false, error: 'Du bist in keinem Online-Raum.' });
    ack?.({ ok: true, online: deliverInvite(friend.id, a, room.code) });
  });

  // Alle am eigenen Stammtisch einladen: Einladung im Stammtisch-Chat und Hinweis bei allen, die online sind
  socket.on('inviteTisch', (_d: unknown, ack?: Ack) => {
    const a = acc();
    if (!a) return ack?.({ ok: false, error: 'Bitte melde dich an.' });
    if (!room || room.solo) return ack?.({ ok: false, error: 'Du bist in keinem Online-Raum.' });
    try {
      const tisch = inviteTisch(a);
      const here = new Set(room.players.map((p) => p.accountId).filter(Boolean));
      let reached = 0, sent = 0;
      for (const id of tisch.members) {
        if (id === a.id || here.has(id)) continue;
        sent++;
        if (deliverInvite(id, a, room.code, undefined, tischLabel(tisch))) reached++;
      }
      ack?.({ ok: true, reached, sent });
    } catch (e) {
      ack?.({ ok: false, error: e instanceof AuthError ? e.message : 'Unerwarteter Fehler.' });
      if (!(e instanceof AuthError)) console.error(e);
    }
  });

  const enter = (r: Room, name: string, token: string | undefined, ack: Ack, accountId: string | null = null) => {
    if (room && me && room !== r) {
      // Socket wechselt den Raum: alten Raum sauber verlassen
      room.disconnect(me, socket.id);
      socket.leave(room.code);
    }
    room = r;
    me = r.join(name, token, socket.id, accountId);
    socket.join(r.code);
    ack({ ok: true, code: r.code, token: me.token, playerId: me.id });
    r.broadcast();
    // Den Chat-Verlauf bekommt nur, wer gerade reinkommt – nicht bei jedem Zug alle
    if (r.chat.length) socket.emit('state', r.publicState(true));
    return me;
  };

  const newRoom = (opts: { solo?: boolean } = {}) => {
    const code = newCode();
    const r = new Room(code, (ev, payload) => io.to(code).emit(ev, payload), opts);
    rooms.set(code, r);
    return r;
  };

  socket.on('createRoom', ({ token, settings }: { token?: string; settings?: Partial<RoomSettings> }, ack: Ack) => {
    const a = acc();
    if (!a) return ack({ ok: false, error: 'Bitte melde dich an.' });
    const r = newRoom();
    if (settings?.theme === 'neon' && !owns(a, 'theme-neon')) delete settings.theme;
    r.settings = cleanSettings(settings);
    enter(r, a.name, token, ack, a.id);
  });

  // Solo gegen Bots: Raum mit drei Bots, Spiel startet sofort
  socket.on('createSolo', (data: { seat?: Seat; settings?: Partial<RoomSettings> }, ack: Ack) => {
    const a = acc();
    if (!a) return ack({ ok: false, error: 'Bitte melde dich an.' });
    const n = a.name;
    const seat: Seat = SEATS.includes(data?.seat as Seat) ? (data.seat as Seat) : 'rot1';
    const r = newRoom({ solo: true });
    if (data?.settings?.theme === 'neon' && !owns(a, 'theme-neon')) delete data.settings.theme;
    r.settings = cleanSettings(data?.settings);
    const p = enter(r, n, undefined, ack, a.id);
    r.takeSeat(p, seat);
    if (r.settings.mode === '1v1') r.addBot(SEATS.find((s) => seatTeam(s) !== seatTeam(seat))!, r.settings.botLevel);
    else for (const s of SEATS) if (s !== seat) r.addBot(s, r.settings.botLevel);
    r.start(p);
  });

  socket.on('joinRoom', ({ code, token }: { code: string; token?: string }, ack: Ack) => {
    const a = acc();
    if (!a) return ack({ ok: false, error: 'Bitte melde dich an.' });
    const r = rooms.get(String(code ?? '').trim().toUpperCase());
    if (!r) return ack({ ok: false, error: 'Diesen Raum gibt es nicht (mehr).' });
    dismissInvite(a.id, undefined, r.code); // Einladung erledigt
    enter(r, a.name, token, ack, a.id);
  });

  // Aktionen im Raum: Fehler gehen als Antwort zurück.
  const act = (event: string, fn: (r: Room, p: ServerPlayer, data: any) => void) => {
    socket.on(event, (data: any, ack?: Ack) => {
      try {
        if (!room || !me) throw new GameError('Du bist in keinem Raum.');
        fn(room, me, data ?? {});
        ack?.({ ok: true });
      } catch (e) {
        const msg = e instanceof GameError ? e.message : 'Unerwarteter Fehler.';
        if (!(e instanceof GameError)) console.error(e);
        ack?.({ ok: false, error: msg });
      }
    });
  };

  act('takeSeat', (r, p, d) => r.takeSeat(p, SEATS.includes(d.seat) ? (d.seat as Seat) : null));
  act('start', (r, p) => r.start(p));
  act('addBot', (r, p, d) => r.addLobbyBot(p, SEATS.includes(d.seat) ? (d.seat as Seat) : null, d.level as BotLevel));
  act('removeBot', (r, p, d) => r.removeLobbyBot(p, String(d.id ?? '')));
  act('hide', (r, p, d) => r.hide(p, d.hand === 'links' ? 'links' : 'rechts' as Hand));
  act('guess', (r, p, d) => r.guess(p, d.hand === 'links' ? 'links' : 'rechts' as Hand));
  act('chooseStarter', (r, p, d) => r.chooseStarter(p, d.seat));
  act('shoot', (r, p, d) => r.shoot(p, Number(d.x), Number(d.y), Number(d.vx), Number(d.vy)));
  act('sip', (r, p, d) => r.sip(p, Number(d.amount), !!d.choked, d.fail));
  act('realDrink', (r, p, d) => r.realDrink(p, d.left, d.photo, d.sips, d.measured));
  act('vote', (r, p, d) => r.vote(p, d.id, d.ok));
  act('omer', (r, p, d) => r.omerDecide(p, d.use === true));
  act('assignSips', (r, p, d) => r.assignSips(p, d.plan, d.dice === true));
  act('lobby', (r, p) => r.backToLobby(p));
  act('rematch', (r, p) => r.rematch(p));
  act('react', (r, p, d) => r.react(p, String(d.emoji ?? '')));
  act('chat', (r, p, d) => r.sendChat(p, String(d.text ?? '')));
  act('settings', (r, p, d) => { if (d.theme === 'neon' && r.settings.theme !== 'neon' && !owns(acc(), 'theme-neon')) delete d.theme; r.setSettings(p, d); });
  act('theme', (r, p, d) => { checkTheme(acc(), d.theme); r.setTheme(p, d.theme); });

  // ---------------------------------------------------------------- Spieltische (Mäxchen, Dart)
  const st = (event: string, fn: (a: Account, d: any) => unknown) => {
    socket.on(event, (d: any, ack?: Ack) => {
      try {
        const a = acc();
        if (!a) throw new AuthError('Bitte melde dich an.');
        const r = fn(a, d ?? {});
        ack?.({ ok: true, ...(r && typeof r === 'object' ? r : {}) });
      } catch (e) {
        if (!(e instanceof AuthError)) console.error(e);
        ack?.({ ok: false, error: e instanceof AuthError ? e.message : 'Unerwarteter Fehler.' });
      }
    });
  };
  const myTable = (a: Account) => { const t = tableOf(a.id); if (!t) throw new AuthError('Du sitzt an keinem Spieltisch.'); return t; };
  st('st:create', (a, d) => { const t = createTable(a, d); t.push(); return { code: t.code }; });
  st('st:join', (a, d) => {
    const t = tableByCode(String(d.code ?? ''));
    if (!t || t.solo) throw new AuthError('Diesen Tisch gibt es nicht (mehr).');
    // Läuft das Spiel schon, schaut man zu (und darf wetten)
    if (tableOf(a.id) === t) t.push(); else if (t.phase === 'lobby') t.add(a); else t.watch(a);
    dismissInvite(a.id, undefined, t.code); // Einladung erledigt
    return { code: t.code };
  });
  st('st:watch', (a, d) => {
    const t = tableByCode(String(d.code ?? ''));
    if (!t || t.solo) throw new AuthError('Diesen Tisch gibt es nicht (mehr).');
    t.watch(a);
    return { code: t.code };
  });
  st('st:mine', (a) => { const t = tableOf(a.id) ?? watchedBy(a.id); if (t) emitTo(a.id, 'st', t.view(a.id)); return { code: t?.code ?? null }; });
  st('st:leave', (a) => { tableOf(a.id)?.leave(a.id); watchedBy(a.id)?.unwatch(a.id); });
  st('st:start', (a) => { myTable(a).start(a.id); });
  st('st:bot', (a, d) => {
    const t = myTable(a);
    if (t.host !== a.id) throw new AuthError('Nur wer den Tisch aufgemacht hat, holt Bots dazu.');
    t.addBot(d.skill === 'leicht' || d.skill === 'schwer' ? d.skill : 'mittel');
  });
  st('st:unbot', (a, d) => { myTable(a).removeBot(a.id, String(d.id ?? '')); });
  st('st:public', (a, d) => { myTable(a).setPublic(a.id, d.on === true); });
  st('st:act', (a, d) => { myTable(a).act(a.id, d); });
  // Liste offener Spieltische (Mäxchen / Dart): wie bei den Leberschuss-Lobbys meldet der Server nur Änderungen
  socket.on('watchTables', (g: unknown) => {
    for (const x of TABLE_GAMES) socket.leave(`tables:${x}`);
    if (g === 'maexchen' || g === 'dart' || g === 'billard' || g === 'werbinich' || g === 'kegeln') { socket.join(`tables:${g}`); socket.emit('tables', { game: g, list: openTables(g) }); }
  });
  st('st:invite', (a, d) => {
    const t = myTable(a), friend = byId(String(d.id ?? ''));
    if (!friend || !areFriends(a, friend)) throw new AuthError('Nur Freunde kann man einladen.');
    if (t.solo) throw new AuthError('An diesen Tisch kann man niemanden einladen.');
    return { online: deliverInvite(friend.id, a, t.code, t.game as TableGame) };
  });
  st('st:inviteTisch', (a) => {
    const t = myTable(a);
    if (t.solo) throw new AuthError('An diesen Tisch kann man niemanden einladen.');
    const tisch = inviteTisch(a);
    const here = new Set(t.players.map((p) => p.id));
    let reached = 0, sent = 0;
    for (const id of tisch.members) {
      if (id === a.id || here.has(id)) continue;
      sent++;
      if (deliverInvite(id, a, t.code, t.game as TableGame, tischLabel(tisch))) reached++;
    }
    return { reached, sent };
  });

  // Live-Vorschau beim Zielen/Verschieben für die anderen Spieler
  socket.on('aim', (d: unknown) => {
    if (room && me?.seat) socket.to(room.code).emit('aim', { seat: me.seat, ...(d as object) });
  });

  socket.on('disconnect', () => {
    if (room && me) room.disconnect(me, socket.id);
    setAccount(null);
  });
});

// Hänger auflösen (Spieler offline) und leere Räume aufräumen
setInterval(() => rooms.forEach((r) => r.tick()), 3_000);
setInterval(() => { try { sweepLotto(); } catch (e) { console.error(e); } sweepTables(); sweepKlau(); for (const t of sweepFehden()) pushTisch(t.members); }, 60_000);
// Happy Hour geht los oder ist vorbei: alle Browser holen sich die Leiste neu
let wasHappy = happyNow();
setInterval(() => { const h = happyNow(); if (h !== wasHappy) { wasHappy = h; pushTicker(); } try { sweepTurniere(); } catch (e) { console.error(e); } }, 15_000);
// Offene Spieltische: nur senden, wenn jemand zuschaut und sich etwas geändert hat
const TABLE_GAMES = ['maexchen', 'dart', 'billard', 'werbinich', 'kegeln'] as const;
const lastTables: Record<string, string> = {};
setInterval(() => {
  for (const g of TABLE_GAMES) {
    if (!io.sockets.adapter.rooms.get(`tables:${g}`)?.size) { lastTables[g] = ''; continue; }
    const list = openTables(g);
    const json = JSON.stringify(list);
    if (json === lastTables[g]) continue;
    lastTables[g] = json;
    io.to(`tables:${g}`).emit('tables', { game: g, list });
  }
}, 1_500);
// Lobby-Liste: statt dass jeder Browser alle paar Sekunden fragt, meldet der Server nur Änderungen
let lastRoomList = '';
setInterval(() => {
  if (!io.sockets.adapter.rooms.get(ROOMLIST)?.size) { lastRoomList = ''; return; }
  const list = openRooms();
  const json = JSON.stringify(list);
  if (json === lastRoomList) return;
  lastRoomList = json;
  io.to(ROOMLIST).emit('rooms', list);
}, 1_500);
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    // Solo-Räume ohne Mensch nach 2 Minuten weg, Online-Räume nach 30 Minuten
    const idle = r.solo ? 2 * 60_000 : 30 * 60_000;
    if (r.connectedCount === 0 && now - r.lastHumanSeen > idle) {
      r.dispose();
      rooms.delete(code);
    }
  }
}, 30_000);

server.listen(PORT, () => console.log(`Kneipe-Server läuft auf http://localhost:${PORT}`));
