# PowerMenu

Press **Super+X** to open a power menu on the current monitor. The menu fades in over 200 ms and accepts input immediately. GNOME's reduced motion setting skips the animation.

## Controls

Hold a tile or its number key for 700 ms to confirm. Release early to cancel. You can also move between tiles with Tab, Shift+Tab or the arrow keys, then hold Space or Enter. Press Escape or click outside the tiles to close the menu.

| Key | Action |
| --- | --- |
| 1 | Lock |
| 2 | Log out |
| 3 | Suspend |
| 4 | Restart |
| 5 | Shut down |
| 6 | Soft reboot |
| 7 | Reboot into UEFI firmware settings |

Save your work first. A completed hold can end your session immediately. The hold timer runs independently of animations. Changes to the monitor layout or menu settings close the overlay and cancel any hold.

## Preferences

Open Power Menu in GNOME Extensions or run `gnome-extensions prefs powermenu@local`. Change the hold time from 400 to 3000 ms or hide actions you rarely use. Hiding a tile disables its shortcut and keeps the remaining numbers unchanged.

Unavailable actions appear dimmed. PowerMenu uses GNOME for locking and logout, checks for session inhibitors before sleep or shutdown requests, and uses systemd-logind for suspend, restart and power off. Soft reboot and firmware setup require systemctl and system support. A failed request shows a notification.

## Build and install

Run these commands from the repository root with GNU Make, GLib tools and GNOME Shell's extension tools installed.

```sh
make package
gnome-extensions install --force powermenu@local.shell-extension.zip
```

Sign out and back in to load the new code. Enable the extension with `gnome-extensions enable powermenu@local` if needed.

The package includes the shared action list and power backend. The current build was tested on GNOME Shell 51.2 under Wayland. Older Shell versions listed in the metadata have not been retested.
