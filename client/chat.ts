// Chat: ein Nachrichtenspeicher pro Raum, dazu die Karte in der Lobby und die Schublade im Spiel.
import { CHAT_MAX_LEN, ChatMsg, seatTeam } from '../shared/types';
import { call, listen, net } from './net';
import { sfx } from './sound';
import { esc, iconLabel } from './ui';

const QUICK = ['Prost! 🍺', 'Schöner Schuss!', 'Oha 😱', 'Glück gehabt 😏', 'Exen! 🍻', 'Revanche!'];

// ---------------------------------------------------------------- Speicher
let room = '';
let msgs: ChatMsg[] = [];
const subs = new Set<(fresh: ChatMsg[]) => void>();

function merge(list: ChatMsg[], code: string) {
  if (code !== room) {
    room = code;
    msgs = [];
  }
  const known = new Set(msgs.map((m) => m.id));
  const fresh = list.filter((m) => !known.has(m.id));
  if (!fresh.length) return;
  msgs = [...msgs, ...fresh].sort((a, b) => a.id - b.id).slice(-80);
  subs.forEach((f) => f(fresh));
}
listen({
  state: (s) => merge(s.chat ?? [], s.code),
  chat: (m) => merge([m], net.state?.code ?? room),
});

function line(m: ChatMsg) {
  const team = m.seat ? seatTeam(m.seat) : 'spec';
  const mine = net.state?.players.some((p) => p.id === net.myId && p.name === m.name && !m.bot);
  return `<div class="cmsg ${mine ? 'mine' : ''}"><b class="cn ${team}">${esc(m.name)}</b><span class="ct">${esc(m.text)}</span></div>`;
}

async function send(input: HTMLInputElement, text = input.value) {
  const t = text.trim();
  if (!t) return;
  const res = await call('chat', { text: t });
  if (res.ok && text === input.value) input.value = '';
}

// ---------------------------------------------------------------- Chat-Box (Lobby-Karte und Spiel-Schublade)
export class ChatBox {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private input: HTMLInputElement;
  private unsub: () => void;
  onNew: (fresh: ChatMsg[]) => void = () => {};

  constructor(kind: 'card' | 'drawer') {
    this.el = document.createElement('div');
    this.el.className = kind === 'card' ? 'card chat' : 'chat drawer';
    this.el.innerHTML = `
      <div class="chead"><h3>💬 Tresen-Talk</h3>${kind === 'drawer' ? '<button class="btn small ghost cclose" type="button" title="Chat schließen">✕</button>' : ''}</div>
      <div class="clist" aria-live="polite"></div>
      <div class="cquick">${QUICK.map((q) => `<button class="qchip" type="button">${esc(q)}</button>`).join('')}</div>
      <form class="cform"><input class="text" maxlength="${CHAT_MAX_LEN}" placeholder="Nachricht…" autocomplete="off" enterkeyhint="send" />
        <button class="btn small primary" type="submit">Senden</button></form>`;
    this.list = this.el.querySelector('.clist')!;
    this.input = this.el.querySelector('input')!;
    this.el.querySelector('form')!.onsubmit = (e) => { e.preventDefault(); send(this.input); };
    this.el.querySelectorAll<HTMLButtonElement>('.qchip').forEach((b) => (b.onclick = () => send(this.input, b.textContent || '')));
    // Tasten im Chat nicht ans Spiel weiterreichen
    this.input.addEventListener('keydown', (e) => e.stopPropagation());
    this.paint();
    this.unsub = (() => {
      const f = (fresh: ChatMsg[]) => { this.paint(); this.onNew(fresh); };
      subs.add(f);
      return () => subs.delete(f);
    })();
  }

  private paint() {
    const atBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 40;
    this.list.innerHTML = msgs.length ? msgs.map(line).join('') : '<div class="muted cempty">Noch still am Tresen. Sag was! 🍺</div>';
    if (atBottom || this.list.scrollTop === 0) this.list.scrollTop = this.list.scrollHeight;
  }

  /** In einen neu gezeichneten Bildschirm einsetzen, ohne Eingabe und Fokus zu verlieren. */
  mount(slot: Element) {
    const focused = document.activeElement === this.input;
    const sel = [this.input.selectionStart, this.input.selectionEnd];
    const scroll = this.list.scrollTop;
    slot.replaceWith(this.el);
    this.list.scrollTop = scroll;
    if (focused) {
      this.input.focus({ preventScroll: true });
      this.input.setSelectionRange(sel[0], sel[1]);
    }
  }

  focus() {
    this.list.scrollTop = this.list.scrollHeight;
    if (matchMedia('(pointer: fine)').matches) this.input.focus({ preventScroll: true });
  }

  destroy() {
    this.unsub();
    this.el.remove();
  }
}

// ---------------------------------------------------------------- Im Spiel: Knopf, Schublade, Sprechblasen
export class GameChat {
  private box = new ChatBox('drawer');
  private bubbles: HTMLElement;
  private unread = 0;
  private open = false;

  constructor(private root: HTMLElement, private btn: HTMLButtonElement) {
    this.bubbles = document.createElement('div');
    this.bubbles.className = 'cbubbles';
    root.append(this.box.el, this.bubbles);
    this.box.el.classList.add('closed');
    btn.onclick = () => this.toggle();
    this.box.el.querySelector<HTMLButtonElement>('.cclose')!.onclick = () => this.toggle(false);
    this.box.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggle(false); });
    this.box.onNew = (fresh) => {
      if (this.open) return;
      const others = fresh.filter((m) => !(m.name === me()?.name && !m.bot));
      if (!others.length) return;
      this.unread += others.length;
      this.paintBtn();
      others.slice(-2).forEach((m) => this.bubble(m));
      sfx.pop();
    };
    this.paintBtn();
  }

  toggle(force?: boolean) {
    this.open = force ?? !this.open;
    this.box.el.classList.toggle('closed', !this.open);
    if (this.open) {
      this.unread = 0;
      this.bubbles.innerHTML = '';
      this.box.focus();
    }
    this.paintBtn();
  }

  private paintBtn() {
    this.btn.innerHTML = iconLabel('💬 Chat', this.unread ? `<span class="cbadge">${Math.min(this.unread, 9)}${this.unread > 9 ? '+' : ''}</span>` : '');
    this.btn.classList.toggle('on', this.open);
  }

  private bubble(m: ChatMsg) {
    const b = document.createElement('div');
    b.className = 'cbubble';
    b.innerHTML = line(m);
    b.onclick = () => this.toggle(true);
    this.bubbles.append(b);
    while (this.bubbles.children.length > 3) this.bubbles.firstElementChild!.remove();
    setTimeout(() => b.classList.add('gone'), 4200);
    setTimeout(() => b.remove(), 4700);
  }

  destroy() {
    this.box.destroy();
    this.bubbles.remove();
  }
}

function me() {
  return net.state?.players.find((p) => p.id === net.myId) ?? null;
}
