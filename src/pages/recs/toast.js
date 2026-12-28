import { postToHost } from './host-bridge.js';

/** Shows a short confirmation in the Bandcamp page, above the player bar (this page lives in an iframe inside it). To undo it, the icon is pressed again. `iconPath`: the path of a 24×24 icon to show before the text. */
export function toast(message, iconPath = '') {
  postToHost({ dr: 'toast', msg: message, icon: iconPath });
}
