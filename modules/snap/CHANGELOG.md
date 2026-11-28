# snap changelog

## Unreleased

- Feature: drag to snap, like Windows 11: drag a window by its title bar to the left or right screen edge for a half, into a corner for a quarter, or to the top edge to fill the screen; a translucent preview shows the zone and the window snaps on release; dragging a snapped window away restores its old size. Global mouse monitor + AX under qrtz's existing Accessibility grant (no new permission or entitlement). Stands down for the zones macOS 15+'s own edge tiling handles while that's on. Config `snap.dragSnap`, on by default (QRT-381)

## 0.1.2 (2026-10-19)

- helper: fix QRTZ_MODELS_DIR optional unwrap in Models.swift (ADR 0212) (8a84a06)
- modules: every unit declares its model reads and grants derive from them (ADR 0212, supersedes ADR 0157 §9) (2313447)

## 0.1.1 (2026-10-19)

- no code changes; republished
