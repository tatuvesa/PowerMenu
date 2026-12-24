# PowerMenu

A GNOME Shell extension for choosing a session or power action on the current monitor.

Press **Super+X** by default. Hold a tile or its number key for 700 ms to confirm. Release early to cancel or press Escape to dismiss the overlay.

| Key | Action |
| --- | --- |
| 1 | Lock |
| 2 | Log out |
| 3 | Suspend |
| 4 | Restart |
| 5 | Shut down |
| 6 | Soft reboot |
| 7 | Reboot into UEFI firmware settings |

Save your work first. Confirmed actions can end the session immediately. Soft reboot and firmware setup depend on system support.

## Package

Run this from the repository root with GNOME Shell's extension tools installed.

```sh
gnome-extensions pack --force .
```

The resulting archive is `powermenu@local.shell-extension.zip`.
