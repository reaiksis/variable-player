// Реестр скинов. Скин = src/skins/<id>.json (палитры, шрифты, флаги) + <id>.css (структура).
// CSS подключён в index.html, здесь только данные. Порядок = порядок карточек в настройках.
import liquid from '../skins/liquid.json' with { type: 'json' };
import classic from '../skins/classic.json' with { type: 'json' };
import material from '../skins/material.json' with { type: 'json' };
import aero from '../skins/aero.json' with { type: 'json' };
import win95 from '../skins/win95.json' with { type: 'json' };
import terminal from '../skins/terminal.json' with { type: 'json' };
import deck from '../skins/deck.json' with { type: 'json' };
import console_ from '../skins/console.json' with { type: 'json' };
import vinyl from '../skins/vinyl.json' with { type: 'json' };

export const SKIN_LIST = [liquid, deck, console_, vinyl, classic, material, aero, win95, terminal];
export const SKINS = Object.fromEntries(SKIN_LIST.map((s) => [s.id, s]));
