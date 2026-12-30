// SVG icons (Material Symbols, the 18 px optical size, converted to a 24×24 grid) and the labels that go with them.
export const HEART = 'M12 21.333l-1.389 -1.25q-2.778 -2.472 -4.583 -4.236t-2.847 -3.139Q2.139 11.333 1.736 10.194T1.333 7.861q0 -2.472 1.694 -4.167t4.167 -1.694q1.361 0 2.639 0.583t2.167 1.639q0.889 -1.056 2.167 -1.639t2.639 -0.583q2.472 0 4.167 1.694t1.694 4.167q0 1.194 -0.389 2.306t-1.431 2.472q-1.042 1.361 -2.861 3.153T13.333 20.139l-1.333 1.194Zm0 -2.694q2.583 -2.306 4.25 -3.931t2.653 -2.833Q19.889 10.667 20.278 9.722t0.389 -1.861q0 -1.639 -1.111 -2.75t-2.75 -1.111q-0.972 0 -1.819 0.403T13.528 5.528l-0.972 1.139h-1.111l-0.972 -1.139q-0.611 -0.722 -1.486 -1.125T7.194 4q-1.639 0 -2.75 1.111t-1.111 2.75q0 0.917 0.361 1.819t1.319 2.097q0.958 1.194 2.639 2.833T12 18.639Zm0 -7.333Z';
export const HEART_FILLED = 'M12 21.333l-1.389 -1.25q-2.778 -2.472 -4.583 -4.236t-2.847 -3.139Q2.139 11.333 1.736 10.194T1.333 7.861q0 -2.472 1.694 -4.167t4.167 -1.694q1.361 0 2.639 0.583t2.167 1.639q0.889 -1.056 2.167 -1.639t2.639 -0.583q2.472 0 4.167 1.694t1.694 4.167q0 1.194 -0.389 2.306t-1.431 2.472q-1.042 1.361 -2.861 3.153T13.333 20.139l-1.333 1.194Z';
/** Circle with a slash: "don't show this again". */
export const BLOCK = 'M7.861 21.833q-1.944 -0.833 -3.403 -2.292T2.167 16.139q-0.833 -1.944 -0.833 -4.139 0 -2.222 0.833 -4.153t2.292 -3.389Q5.917 3 7.861 2.167t4.153 -0.833q2.208 0 4.139 0.833t3.389 2.292Q21 5.917 21.833 7.847T22.667 12q0 2.194 -0.833 4.139t-2.292 3.403Q18.083 21 16.153 21.833t-4.139 0.833Q9.806 22.667 7.861 21.833Zm4.139 -1.167q1.528 0 2.889 -0.5t2.472 -1.389L5.222 6.639q-0.889 1.111 -1.389 2.472t-0.5 2.889q0 3.611 2.528 6.139t6.139 2.528Zm6.778 -3.306q0.889 -1.111 1.389 -2.472t0.5 -2.889q0 -3.611 -2.528 -6.139t-6.139 -2.528q-1.528 0 -2.889 0.5t-2.472 1.389l12.139 12.139ZM12 12Z';


/** Circle with a plus: add a song to Liked Songs. Once it is there: a filled disc with a check mark cut out of it (filled, like the heart). */
export const ADD_CIRCLE = 'M11 17.333h2v-4.333h4.333v-2H13v-4.333h-2v4.333H6.667v2h4.333v4.333Zm1.008 5.333Q9.806 22.667 7.861 21.833t-3.403 -2.292Q3 18.083 2.167 16.14t-0.833 -4.153Q1.333 9.778 2.167 7.847q0.833 -1.931 2.292 -3.389T7.86 2.167q1.943 -0.833 4.153 -0.833t4.14 0.833q1.931 0.833 3.389 2.292T21.833 7.853q0.833 1.937 0.833 4.139Q22.667 14.194 21.833 16.139t-2.292 3.403Q18.083 21 16.147 21.833q-1.937 0.833 -4.139 0.833Zm-0.008 -2q3.611 0 6.139 -2.528t2.528 -6.139q0 -3.611 -2.528 -6.139t-6.139 -2.528q-3.611 0 -6.139 2.528t-2.528 6.139q0 3.611 2.528 6.139t6.139 2.528Zm0 -8.667Z';
export const CHECK_CIRCLE = 'M10.583 16l6.611 -6.583 -1.417 -1.417 -5.194 5.167 -2.361 -2.333 -1.417 1.417 3.778 3.75Zm1.417 6.667q-2.194 0 -4.139 -0.833t-3.403 -2.292Q3 18.083 2.167 16.139T1.333 12q0 -2.222 0.833 -4.153t2.292 -3.389Q5.917 3 7.861 2.167t4.139 -0.833q2.222 0 4.153 0.833t3.389 2.292Q21 5.917 21.833 7.847T22.667 12q0 2.194 -0.833 4.139t-2.292 3.403Q18.083 21 16.153 21.833T12 22.667Z';
export const wishlistLabel = (on) => (on ? 'Remove from wishlist' : 'Add to wishlist');
export const saveLabel = (on, song = false) => (song ? (on ? 'Remove from Liked Songs' : 'Add to Liked Songs') : (on ? 'Remove album from Liked Songs' : 'Add album to Liked Songs')); // on the cards: the song of the card, or the whole album when its song is not known
export const dislikeLabel = (on) => (on ? 'Show this album again' : "Don't show music like this");

/** In place of an icon while something is being made, and four bars that move while a list plays (dots while it is paused). */
export const SPINNER = '<svg class="dr-spinner" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle class="dr-spinner-track" cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="9" stroke-dasharray="20 60" stroke-linecap="round"/></svg>';
const wave = (cls) => `<span class="dr-wave${cls}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
export const WAVE = wave('');
export const WAVE_STILL = wave(' is-still');

/** An icon that carries its own accessible name. */
export const labelledIcon = (path, label) =>
  `<svg viewBox="0 0 24 24" role="img" aria-label="${label}"><title>${label}</title><path d="${path}"/></svg>`;

/** A purely decorative icon. */
export const decorativeIcon = (path) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${path}"/></svg>`;

/** A decorative icon in the colour of the text around it. */
export const textIcon = (path) => fillIcon(path);

/** Filled icons inside buttons (Material Symbols, 24×24): the list buttons and the arrow of the genre button. */
const fillIcon = (path, rule = 'nonzero', cls = '') =>
  `<svg class="dr-icon${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill-rule="${rule}" d="${path}"/></svg>`;

const SPARKLES_PATH = 'M5.417 21.306l1.75 -7.389L1.333 8.944l7.667 -0.667 3 -6.972 3 7 7.667 0.639 -5.833 4.972 1.75 7.389 -6.583 -3.917 -6.583 3.917Zm11.944 -14.639 0.611 -2.472 -1.972 -1.639 2.611 -0.222 1 -2.333 1.028 2.333 2.583 0.222 -1.972 1.639 0.583 2.472 -2.222 -1.306 -2.25 1.306Z';
export const SPARKLES_ICON = fillIcon(SPARKLES_PATH);
const TAGS_PATH = 'M11.139 22.667q-0.389 0 -0.75 -0.139t-0.667 -0.444L1.917 14.25q-0.304 -0.304 -0.444 -0.67Q1.333 13.213 1.333 12.833q0 -0.389 0.139 -0.736t0.444 -0.653l9.535 -9.536Q11.75 1.611 12.112 1.472q0.362 -0.139 0.749 -0.139h7.806q0.825 0 1.412 0.587Q22.667 2.508 22.667 3.333v7.806q0 0.395 -0.139 0.753 -0.139 0.358 -0.436 0.655L12.556 22.083q-0.306 0.306 -0.667 0.444t-0.75 0.139Zm6.861 -15q0.694 0 1.181 -0.486T19.667 6q0 -0.694 -0.486 -1.181T18 4.333q-0.694 0 -1.181 0.486T16.333 6q0 0.694 0.486 1.181T18 7.667Z';
export const TAGS_ICON = fillIcon(TAGS_PATH);
const TARGET_ARROW_PATH = 'M12 22.667q-2.194 0 -4.139 -0.833t-3.403 -2.292Q3 18.083 2.167 16.139T1.333 12q0 -2.222 0.833 -4.153t2.292 -3.389Q5.917 3 7.861 2.167t4.139 -0.833q1.611 0 3.069 0.458T17.778 3.056l-1.472 1.417q-0.972 -0.556 -2.056 -0.847T12 3.333q-3.611 0 -6.139 2.528t-2.528 6.139q0 3.611 2.528 6.139t6.139 2.528q3.611 0 6.139 -2.528t2.528 -6.139q0 -0.806 -0.139 -1.542T20.139 9l1.528 -1.5q0.472 1.028 0.736 2.153T22.667 12q0 2.194 -0.833 4.139t-2.292 3.403Q18.083 21 16.153 21.833T12 22.667Zm0 -4.333q-2.639 0 -4.486 -1.847T5.667 12q0 -2.639 1.847 -4.486T11.972 5.667q0.667 0 1.319 0.125T14.583 6.194l-1.611 1.556q-0.25 -0.056 -0.486 -0.083t-0.486 -0.028q-1.833 0 -3.097 1.264T7.639 12q0 1.833 1.264 3.083T12 16.333q0.889 0 1.694 -0.333t1.389 -0.917q0.444 -0.444 0.722 -0.972t0.417 -1.111l2.028 -2q0.222 1.472 -0.222 2.917t-1.556 2.556q-0.861 0.861 -2 1.361t-2.472 0.5Zm0 -3.917L9 11.417l1.417 -1.417 1.583 1.583 8.583 -8.583 1.417 1.417 -10 10Z';
export const TARGET_ARROW_ICON = fillIcon(TARGET_ARROW_PATH);
const ARTIST_PATH = 'M12 12q-1.65 0-2.825-1.175T8 8t1.175-2.825T12 4t2.825 1.175T16 8t-1.175 2.825T12 12Zm-8 8v-2.8q0-.85.438-1.562T5.6 14.55q1.55-.775 3.15-1.162T12 13t3.25.388 3.15 1.162q.725.375 1.163 1.088T20 17.2V20Z';
export const ARTIST_ICON = fillIcon(ARTIST_PATH);
/** The icon of each list as a path, for the notice on the Bandcamp page (which draws it itself: no markup goes there). */
export const LIST_ICON_PATHS = { tags: TAGS_PATH, best: TARGET_ARROW_PATH, surprise: SPARKLES_PATH, artist: ARTIST_PATH };
export const CHEVRON_DOWN_ICON = fillIcon('M12 14.667 6.667 9.333h10.667L12 14.667Z', 'nonzero', ' icon-chevron'); // Material's arrow_drop_down

/** Section headings of a genre list. "From your collection": Bandcamp's own collection icon (the one of its top menu). "From Bandcamp Discover": the compass of Material Symbols (explore, rounded, outline; the viewBox is cropped so it weighs the same as the other icons). */
const headingIcon = (viewBox, body) => `<svg class="dr-icon" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;
export const COLLECTION_SECTION_ICON = headingIcon('0 0 24 24', '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.657 8.31c0-.7.567-1.269 1.268-1.269H18.91c.7 0 1.268.568 1.268 1.269v13.187c0 .7-.567 1.268-1.268 1.268H5.925c-.7 0-1.268-.568-1.268-1.268zm1.521.253v12.68h12.479V8.563z"/><path d="M18.64 5.088v.608H6.195v-.608c0-.337.348-.61.778-.61h10.889c.43 0 .778.273.778.61"/><path d="M17.084 2.678v.508H7.751v-.508c0-.28.348-.507.778-.507h7.777c.43 0 .778.227.778.507"/><path fill-rule="evenodd" clip-rule="evenodd" d="M12.418 13.33c-.823 0-1.529.683-1.529 1.573s.706 1.573 1.529 1.573c.822 0 1.528-.682 1.528-1.573s-.706-1.573-1.528-1.573m-4.694 1.573c0-2.595 2.08-4.738 4.694-4.738s4.694 2.143 4.694 4.738-2.08 4.74-4.694 4.74-4.694-2.144-4.694-4.74"/>');
export const DISCOVER_SECTION_ICON = headingIcon('30 -930 900 900', '<path d="M480-440q-17 0-28.5-11.5T440-480q0-17 11.5-28.5T480-520q17 0 28.5 11.5T520-480q0 17-11.5 28.5T480-440Zm0 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320ZM297-277l250-117q6-3 11-8t8-11l117-250q5-10-2.5-17.5T663-683L413-566q-6 3-11 8t-8 11L277-297q-5 10 2.5 17.5T297-277Z"/>');

/** The note of a list with nothing new from the collection (Material Symbols "info", filled; the viewBox is cropped like the headings'). */
export const INFO_NOTE_ICON = '<svg class="dr-icon" viewBox="30 -930 900 900" aria-hidden="true" focusable="false"><path d="M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></svg>';
