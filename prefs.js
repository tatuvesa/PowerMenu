import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import {ACTIONS} from './actions.js';

export default class PowerMenuPreferences extends ExtensionPreferences {
    async fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Power Menu', icon_name: 'system-shutdown-symbolic'});
        window.add(page);
        const controls = new Adw.PreferencesGroup({title: 'Confirmation'});
        page.add(controls);
        const duration = Adw.SpinRow.new_with_range(400, 3000, 50);
        duration.title = 'Hold duration (ms)';
        duration.subtitle = 'Release early to cancel. The default is 700 ms.';
        settings.bind('hold-duration', duration, 'value', Gio.SettingsBindFlags.DEFAULT);
        controls.add(duration);

        const tiles = new Adw.PreferencesGroup({
            title: 'Visible actions',
            description: 'Hiding an action also disables its number key. Keep at least one action visible.',
        });
        page.add(tiles);
        const rows = ACTIONS.map(({id, label}, index) => {
            const row = new Adw.SwitchRow({title: `${index + 1}   ${label}`});
            tiles.add(row);
            row.connect('notify::active', () => {
                const hidden = new Set(settings.get_strv('hidden-actions'));
                if (row.active === !hidden.has(id))
                    return;
                if (row.active)
                    hidden.delete(id);
                else
                    hidden.add(id);
                settings.set_strv('hidden-actions', [...hidden]);
            });
            return row;
        });
        const sync = () => {
            const hidden = settings.get_strv('hidden-actions');
            const visible = ACTIONS.filter(action => !hidden.includes(action.id));
            rows.forEach((row, i) => {
                row.active = !hidden.includes(ACTIONS[i].id);
                row.sensitive = !row.active || visible.length > 1;
            });
        };
        sync();
        const signal = settings.connect('changed::hidden-actions', sync);
        window.connect('close-request', () => {
            settings.disconnect(signal);
            return false;
        });
    }
}
