import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';

const SESSION = ['org.gnome.SessionManager', '/org/gnome/SessionManager',
    'org.gnome.SessionManager'];
const LOGIN = ['org.freedesktop.login1', '/org/freedesktop/login1',
    'org.freedesktop.login1.Manager'];
const SYSTEMD = ['org.freedesktop.systemd1', '/org/freedesktop/systemd1',
    'org.freedesktop.systemd1.Manager'];

function call(service, method, args, cancellable, timeout = 3000) {
    const bus = service === SESSION ? Gio.DBus.session : Gio.DBus.system;
    return new Promise((resolve, reject) => {
        bus.call(...service, method, args, null, Gio.DBusCallFlags.NONE, timeout,
            cancellable, (connection, result) => {
                try {
                    resolve(connection.call_finish(result).deepUnpack()[0]);
                } catch (error) {
                    reject(error);
                }
            });
    });
}

async function specialReboot(id, cancellable) {
    const args = id === 'uefi' ? ['reboot', '--firmware-setup'] : ['soft-reboot'];
    const process = Gio.Subprocess.new(['systemctl', '--check-inhibitors=yes', ...args],
        Gio.SubprocessFlags.STDERR_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE);
    await new Promise((resolve, reject) => {
        process.communicate_utf8_async(null, cancellable, (proc, result) => {
            try {
                const [, , stderr] = proc.communicate_utf8_finish(result);
                if (!proc.get_successful())
                    throw new Error(stderr.trim() || 'The system declined the reboot request.');
                resolve();
            } catch (error) {
                reject(error);
            }
        });
    });
}

export class PowerActions {
    constructor() {
        this._cancel = new Gio.Cancellable();
        this._system = SystemActions.getDefault();
        this._lockdown = new Gio.Settings({schema_id: 'org.gnome.desktop.lockdown'});
        this._systemctl = GLib.find_program_in_path('systemctl');
        this._firmware = false;
        this._soft = false;
        this._probe();
    }

    async _probe() {
        if (!this._systemctl)
            return;
        const [firmware, unit] = await Promise.all([
            call(LOGIN, 'CanRebootToFirmwareSetup', null, this._cancel).catch(() => null),
            call(SYSTEMD, 'GetUnitFileState', new GLib.Variant('(s)', ['soft-reboot.target']),
                this._cancel).catch(() => null),
        ]);
        if (this._cancel.is_cancelled())
            return;
        this._firmware = ['yes', 'challenge'].includes(firmware);
        this._soft = !!unit && !unit.startsWith('masked') && unit !== 'bad';
        this.onChanged?.();
    }

    watch(callback) {
        this.onChanged = callback;
        this._signals = ['can-lock-screen', 'can-suspend', 'can-restart', 'can-power-off']
            .map(prop => this._system.connect(`notify::${prop}`, callback));
        this._lockSignal = this._lockdown.connect('changed::disable-log-out', callback);
        this._system.forceUpdate();
    }

    unwatch() {
        for (const id of this._signals ?? [])
            this._system.disconnect(id);
        this._signals = [];
        if (this._lockSignal)
            this._lockdown.disconnect(this._lockSignal);
        this._lockSignal = 0;
        this.onChanged = null;
    }

    available(id) {
        const system = this._system;
        switch (id) {
        case 'lock': return system.canLockScreen;
        case 'logout': return !this._lockdown.get_boolean('disable-log-out');
        case 'suspend': return system.canSuspend;
        case 'restart': return system.canRestart;
        case 'shutdown': return system.canPowerOff;
        case 'soft-reboot': return system.canRestart && this._soft;
        case 'uefi': return system.canRestart && this._firmware;
        default: return false;
        }
    }

    async perform(id) {
        if (!this.available(id))
            throw new Error('This action is unavailable.');
        if (id === 'lock')
            return this._system.activateLockScreen();
        if (id === 'logout') {
            // NO_CONFIRMATION preserves the original hold gesture. Never force logout.
            return call(SESSION, 'Logout', new GLib.Variant('(u)', [1]), this._cancel, -1);
        }

        // GNOME session inhibitor flags: logout = 1, suspend = 4.
        const flags = id === 'suspend' ? 4 : 1;
        if (await call(SESSION, 'IsInhibited', new GLib.Variant('(u)', [flags]), this._cancel))
            throw new Error('An application is blocking this action. Check your open apps and try again.');
        if (this._cancel.is_cancelled() || !this.available(id))
            throw new Error('This action is no longer available.');
        if (id === 'uefi' || id === 'soft-reboot')
            return specialReboot(id, this._cancel);
        const method = {suspend: 'Suspend', restart: 'Reboot', shutdown: 'PowerOff'}[id];
        return call(LOGIN, method, new GLib.Variant('(b)', [true]), this._cancel, -1);
    }

    destroy() {
        this.unwatch();
        this._cancel.cancel();
    }
}
