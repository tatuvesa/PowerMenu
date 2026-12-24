import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const HOLD_MS = 700; // how long to hold, in milliseconds
const COLUMNS = 4;

const run = argv => Gio.Subprocess.new(argv, Gio.SubprocessFlags.NONE);

const ACTIONS = [
    ['Lock', 'system-lock-screen-symbolic', () => Main.screenShield.lock(true)],
    ['Log out', 'system-log-out-symbolic',
        () => run(['gnome-session-quit', '--logout', '--no-prompt'])],
    ['Suspend', 'weather-clear-night-symbolic', () => run(['systemctl', 'suspend'])],
    ['Restart', 'system-reboot-symbolic', () => run(['systemctl', 'reboot'])],
    ['Shut down', 'system-shutdown-symbolic', () => run(['systemctl', 'poweroff'])],
    ['Soft reboot', 'view-refresh-symbolic', () => run(['systemctl', 'soft-reboot'])],
    ['UEFI', 'emblem-system-symbolic',
        () => run(['systemctl', 'reboot', '--firmware-setup'])],
];

function column(params) {
    const box = new St.BoxLayout(params);
    box.layout_manager.orientation = Clutter.Orientation.VERTICAL;
    return box;
}

const indexForKey = symbol => {
    for (const first of [Clutter.KEY_1, Clutter.KEY_KP_1]) {
        const i = symbol - first;
        if (i >= 0 && i < ACTIONS.length)
            return i;
    }
    return -1;
};

export default class PowerMenu extends Extension {
    enable() {
        Main.wm.addKeybinding('toggle-menu', this.getSettings(),
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this._open());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-menu');
        this._close();
    }

    _open() {
        if (this._overlay)
            return;

        const monitor = Main.layoutManager.currentMonitor;
        this._overlay = new St.Widget({
            style_class: 'powermenu-overlay',
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            x: monitor.x, y: monitor.y,
            width: monitor.width, height: monitor.height,
        });
        const panel = column({
            x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'spacing: 14px;',
        });
        this._overlay.add_child(panel);

        let row;
        this._fills = ACTIONS.map(([name, icon], i) => {
            if (i % COLUMNS === 0) {
                row = new St.BoxLayout({
                    x_align: Clutter.ActorAlign.CENTER,
                    style: 'spacing: 14px;',
                });
                panel.add_child(row);
            }
            const content = column({style: 'spacing: 8px;'});
            const center = {x_align: Clutter.ActorAlign.CENTER};
            content.add_child(new St.Icon({icon_name: icon, icon_size: 48, ...center}));
            content.add_child(new St.Label({text: name, ...center}));
            content.add_child(new St.Label({
                text: `${i + 1}`, style_class: 'powermenu-number', ...center,
            }));
            const fill = new St.Widget({style_class: 'powermenu-fill', x_expand: true});
            fill.scale_x = 0;
            content.add_child(fill);

            const button = new St.Button({style_class: 'powermenu-tile', child: content});
            button.connect('notify::pressed', () => {
                if (button.pressed)
                    this._startHold(i);
                else
                    this._cancelHold(i);
            });
            row.add_child(button);
            return fill;
        });

        this._overlay.connect('key-press-event', (_actor, event) => {
            const symbol = event.get_key_symbol();
            if (symbol === Clutter.KEY_Escape)
                this._close();
            else if (indexForKey(symbol) >= 0)
                this._startHold(indexForKey(symbol));
            return Clutter.EVENT_STOP;
        });
        this._overlay.connect('key-release-event', (_actor, event) => {
            const i = indexForKey(event.get_key_symbol());
            if (i >= 0)
                this._cancelHold(i);
            return Clutter.EVENT_STOP;
        });
        // Clicking the dimmed background closes the menu
        this._overlay.connect('button-release-event', () => {
            this._close();
            return Clutter.EVENT_STOP;
        });

        Main.layoutManager.addTopChrome(this._overlay);
        this._grab = Main.pushModal(this._overlay,
            {actionMode: Shell.ActionMode.SYSTEM_MODAL});
        this._overlay.grab_key_focus();
    }

    _startHold(i) {
        if (this._held === i)
            return; // key repeat
        this._cancelHold();
        this._held = i;
        this._fills[i].ease({
            scale_x: 1,
            duration: HOLD_MS,
            mode: Clutter.AnimationMode.LINEAR,
        });
        // A separate timer, so the delay holds even with animations turned off
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD_MS, () => {
            this._timer = null;
            const action = ACTIONS[i][2];
            this._close();
            action();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHold(i = this._held) {
        if (i !== this._held || this._held === undefined)
            return;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = null;
        this._fills[i].remove_all_transitions();
        this._fills[i].scale_x = 0;
        this._held = undefined;
    }

    _close() {
        if (!this._overlay)
            return;
        this._cancelHold();
        const overlay = this._overlay;
        this._overlay = null;
        Main.popModal(this._grab);
        this._grab = null;
        Main.layoutManager.removeChrome(overlay);
        overlay.destroy();
        this._fills = null;
    }
}
