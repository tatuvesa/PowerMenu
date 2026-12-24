.PHONY: package check
check:
	glib-compile-schemas --strict --dry-run schemas
package: check
	gnome-extensions pack --force --extra-source=actions.js --extra-source=power.js .
