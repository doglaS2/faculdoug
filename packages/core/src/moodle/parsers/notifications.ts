import { load } from 'cheerio';
import type { MoodleNotification } from '../types';
import { collapse, listAt, num, optStr, str } from './util';

/** Texto puro de um trecho HTML, com espaços colapsados. */
export function htmlToText(html: string): string {
  return collapse(load(html, null, false).text());
}

/** `message_popup_get_popup_notifications` → notificações (texto com no máximo 200 caracteres). */
export function parseNotifications(json: unknown): MoodleNotification[] {
  return listAt(json, 'notifications', 'notifications').map((n) => ({
    id: num(n.id, 'notifications'),
    subject: str(n.subject),
    text: htmlToText(str(n.smallmessage)).slice(0, 200),
    url: optStr(n.contexturl),
    component: str(n.component),
    eventType: str(n.eventtype),
    timeCreated: num(n.timecreated, 'notifications'),
    read: n.read === true,
  }));
}
