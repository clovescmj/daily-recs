// Commands sent by the player bar in the Bandcamp tab (postMessage), after validation.
import { session } from './session.js';
import * as player from './player.js';
import { exportBackupFile, exportLikedSongs, importBackupFile } from './export.js';
import { newDayAccepted } from './new-day.js';
import { answerReview } from './review.js';
import { openArtistSearch } from './views.js';
import { dislikeAlbum, saveAlbumSong, setSave, setWish, undoDislike } from './wishlist-actions.js';

const isFraction = (v) => typeof v === 'number' && Number.isFinite(v);
const isAlbumId = (v) => (typeof v === 'string' || typeof v === 'number') && /^\d+$/.test(String(v));

const isTrack = (v) => Boolean(v) && typeof v === 'object' && isAlbumId(v.id) && Number.isInteger(v.i) && v.i >= 0 && v.i < 1000;
const isPlace = (v) => isTrack(v) && isFraction(v.time) && v.time >= 0;   // a song and the second it was at
const targetId = (v) => (isAlbumId(v) ? String(v) : (player.currentAlbum() || {}).id);

const COMMANDS = {
  toggle: () => player.togglePlay(),
  prev: () => player.previousTrack(),
  next: () => player.skipTrack(),
  pause: () => player.pause(),
  resume: (v) => isPlace(v) && player.resumeAfterReload({ id: String(v.id), i: v.i, time: v.time, playing: v.playing === true, liked: v.liked === true }),   // after the Reload or Update button of a notice
  mute: () => player.toggleMute(),
  seek: (v) => isFraction(v) && player.seekTo(Math.max(0, Math.min(1, v))),
  seekBy: (v) => isFraction(v) && player.seekBy(Math.max(-60, Math.min(60, v))),
  vol: (v) => isFraction(v) && player.setVolume(v),
  playAlbum: (v) => isAlbumId(v) && player.chooseAlbum(String(v)),   // a card (or a row of the queue): its song, and the list goes on
  // the heart and the thumb down act on the album named in the command (the queue's items), or on the one that is playing
  // an action counts for "Your listening" when it comes from the lists: a card or a row of the queue, or the bar while the lists play
  wish: (v) => { const id = targetId(v); return id && setWish(id, !session.wished.has(id), isAlbumId(v) || player.playContext() === 'list'); },
  // the + : the track that is playing, or the one named in the command (from the Liked list)
  save: (v) => { const track = isTrack(v) ? v : player.currentTrack(); return track && setSave(track, !session.saved.has(`${track.id}:${track.i}`), !isTrack(v) && player.playContext() === 'list'); },
  // the + of a row of the queue or of a card: the song of the card (an album whose song is not known: the album)
  saveAlbum: (v) => isAlbumId(v) && saveAlbumSong(String(v)),
  // the window "Backup & export" of the Liked Songs list
  exportLiked: () => exportLikedSongs(),
  exportBackup: () => exportBackupFile(),
  importBackup: (v) => v instanceof Blob && importBackupFile(v),
  openMenu: (v) => v === 'artist' && openArtistSearch(),   // the button of the news
  reviewAnswer: (v) => (v === 'accepted' || v === 'dismissed') && answerReview(v),   // the review notice: its link was opened, or its X pressed
  newDay: () => newDayAccepted(),                                            // the button of the "new day" notice
  playLiked: (v) => isTrack(v) && player.playSavedTrack(String(v.id), v.i),     // a song of Liked Songs: playback goes on with the Liked Songs
  playTrack: (v) => isTrack(v) && player.playEarlierTrack(String(v.id), v.i),   // a song that played before: it plays again, and playback goes on as it was
  dislike: (v) => {
    const id = targetId(v);
    if (!id) return undefined;
    return session.dislikedThisVisit.has(id) ? undoDislike(id) : dislikeAlbum(id);
  },
};

export function runCommand(name, value) {
  if (Object.hasOwn(COMMANDS, name)) COMMANDS[name](value);
}
