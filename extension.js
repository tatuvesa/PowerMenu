import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ACTIONS} from './actions.js';
import {PowerActions} from './power.js';

const FADE_MS = 200;

function column(params) {
    const box = new St.BoxLayout(params);
    box.layout_manager.orientation = Clutter.Orientation.VERTICAL;
    return box;
}

export default class PowerMenu extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._power = new PowerActions();
        this._pending = false;
        Main.wm.addKeybinding('toggle-menu', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this._open());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-menu');
        this._close();
        this._power.destroy();
        this._power = null;
        this._settings = null;
    }

    _open() {
        if (this._overlay || this._pending)
            return;
        const monitor = Main.layoutManager.currentMonitor;
        if (!monitor)
            return;
        const hidden = this._settings.get_strv('hidden-actions');
        const actions = ACTIONS.filter(action => !hidden.includes(action.id));
        if (!actions.length) {
            this.openPreferences();
            return;
        }
        this._duration = this._settings.get_int('hold-duration');
        const overlay = new St.Widget({
            style_class: 'powermenu-overlay',
            accessible_name: 'Power Menu',
            layout_manager: new Clutter.BinLayout(),
            reactive: true, opacity: 0,
            x: monitor.x, y: monitor.y,
            width: monitor.width, height: monitor.height,
        });
        this._overlay = overlay;
        const panel = column({
            style_class: 'powermenu-grid',
            x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        overlay.add_child(panel);
        this._tiles = actions.map(action => this._createTile(action));
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        this._columns = Math.max(1, Math.min(4, Math.floor(monitor.width / (182 * scale))));
        for (let i = 0; i < this._tiles.length; i += this._columns) {
            const row = new St.BoxLayout({
                style_class: 'powermenu-grid',
                x_align: Clutter.ActorAlign.CENTER,
            });
            panel.add_child(row);
            for (const tile of this._tiles.slice(i, i + this._columns))
                row.add_child(tile.button);
        }
        overlay.connect('captured-event', (_, event) => {
            const type = event.type();
            if (type === Clutter.EventType.KEY_PRESS || type === Clutter.EventType.KEY_RELEASE) {
                this._key(event, type === Clutter.EventType.KEY_PRESS);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS &&
                global.stage.get_event_actor(event) === overlay) {
                this._close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        Main.layoutManager.addTopChrome(overlay);
        this._grab = Main.pushModal(overlay, {actionMode: Shell.ActionMode.SYSTEM_MODAL});
        if (this._grab.is_revoked?.() ||
            (this._grab.get_seat_state && this._grab.get_seat_state() !== Clutter.GrabState.ALL)) {
            this._close();
            return;
        }
        // A visibility or timing change invalidates any hold already in progress.
        this._config = this._settings.connect('changed', () => this._close());
        this._monitors = Main.layoutManager.connect('monitors-changed', () => this._close());
        this._focus = global.stage.connect('notify::key-focus', () => {
            const focus = global.stage.get_key_focus();
            if (!focus || !overlay.contains(focus))
                this._cancelHold();
        });
        this._power.watch(() => this._syncAvailability());
        this._syncAvailability();
        overlay.ease({opacity: 255, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    _createTile(action) {
        const number = ACTIONS.indexOf(action) + 1;
        const content = column({style_class: 'powermenu-content'});
        const center = {x_align: Clutter.ActorAlign.CENTER};
        content.add_child(new St.Icon({icon_name: action.icon, icon_size: 48, ...center}));
        content.add_child(new St.Label({text: action.label, ...center}));
        content.add_child(new St.Label({text: String(number), style_class: 'powermenu-number', ...center}));
        const fill = new St.Widget({style_class: 'powermenu-fill', x_expand: true, scale_x: 0});
        content.add_child(fill);
        const button = new St.Button({
            style_class: 'powermenu-tile', child: content, track_hover: true,
            accessible_name: `${action.label}, hold ${number} for ${this._duration} milliseconds`,
        });
        const tile = {action, button, fill, number};
        button.connect('notify::pressed', () => {
            if (button.pressed)
                this._startHold(tile, button);
            else if (this._held?.source === button)
                this._cancelHold();
        });
        return tile;
    }

    _syncAvailability() {
        for (const tile of this._tiles) {
            const available = this._power.available(tile.action.id);
            tile.button.reactive = available;
            tile.button.can_focus = available;
            if (available)
                tile.button.remove_style_pseudo_class('insensitive');
            else
                tile.button.add_style_pseudo_class('insensitive');
            if (!available && this._held?.tile === tile)
                this._cancelHold();
        }
    }

    _key(event, pressed) {
        const key = event.get_key_symbol();
        const code = event.get_key_code();
        if (!pressed) {
            if (this._held?.source === code)
                this._cancelHold();
            return;
        }
        if (key === Clutter.KEY_Escape) {
            this._close();
            return;
        }
        if (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)
            return;
        const focus = global.stage.get_key_focus();
        const selected = this._tiles.find(tile => tile.button === focus);
        const tile = this._tiles.find(t =>
            key === Clutter.KEY_1 + t.number - 1 || key === Clutter.KEY_KP_1 + t.number - 1);
        if (tile) {
            this._startHold(tile, code);
        } else if ([Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space].includes(key)) {
            if (selected)
                this._startHold(selected, code);
        } else {
            const reverse = !!(event.get_state() & Clutter.ModifierType.SHIFT_MASK);
            const steps = new Map([
                [Clutter.KEY_Left, -1], [Clutter.KEY_Right, 1],
                [Clutter.KEY_Up, -this._columns], [Clutter.KEY_Down, this._columns],
                [Clutter.KEY_Tab, reverse ? -1 : 1], [Clutter.KEY_ISO_Left_Tab, -1],
            ]);
            if (steps.has(key))
                this._moveFocus(selected, steps.get(key));
        }
    }

    _moveFocus(selected, step) {
        this._cancelHold();
        const count = this._tiles.length;
        let index = selected ? this._tiles.indexOf(selected) + step : step < 0 ? count - 1 : 0;
        index = Math.abs(step) === 1
            ? (index + count) % count
            : Math.max(0, Math.min(count - 1, index));
        for (let n = 0; n < count; n++) {
            const button = this._tiles[index].button;
            if (button.reactive) {
                button.grab_key_focus();
                return;
            }
            index = (index + Math.sign(step) + count) % count;
        }
    }

    _startHold(tile, source) {
        if (!this._overlay || !tile.button.reactive || this._held?.source === source)
            return;
        this._cancelHold();
        this._held = {tile, source};
        tile.button.add_style_class_name('powermenu-held');
        tile.fill.ease({scale_x: 1, duration: this._duration, mode: Clutter.AnimationMode.LINEAR});
        // Completion must never depend on animation settings or a transition callback.
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._duration, () => {
            this._timer = 0;
            const focus = global.stage.get_key_focus();
            const confirm = focus && this._overlay.contains(focus) &&
                !this._grab.is_revoked?.() && tile.button.reactive &&
                (source !== tile.button || tile.button.pressed);
            this._close();
            if (confirm)
                this._perform(tile.action);
            return GLib.SOURCE_REMOVE;
        });
    }

    async _perform(action) {
        const power = this._power;
        this._pending = true;
        try {
            await power.perform(action.id);
        } catch (error) {
            if (this._power === power)
                Main.notifyError(`Power Menu — ${action.label} failed`, error.message);
        } finally {
            if (this._power === power)
                this._pending = false;
        }
    }

    _cancelHold() {
        if (!this._held)
            return;
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
        const {tile} = this._held;
        this._held = null;
        tile.button.remove_style_class_name('powermenu-held');
        tile.fill.remove_all_transitions();
        tile.fill.scale_x = 0;
    }

    _close() {
        if (!this._overlay)
            return;
        this._cancelHold();
        this._power.unwatch();
        if (this._config)
            this._settings.disconnect(this._config);
        this._config = 0;
        if (this._focus)
            global.stage.disconnect(this._focus);
        if (this._monitors)
            Main.layoutManager.disconnect(this._monitors);
        this._focus = this._monitors = 0;
        const overlay = this._overlay;
        this._overlay = null;
        overlay.remove_all_transitions();
        Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(overlay);
        overlay.destroy();
        this._tiles = null;
    }
}
