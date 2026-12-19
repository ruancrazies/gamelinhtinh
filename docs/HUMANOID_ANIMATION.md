# Humanoid animation

Player pose synthesis lives in `HumanoidAnimator`; its input is a small state snapshot, and it writes one layered pose per update. Locomotion uses measured movement speed to advance stride, while upper-body actions overlay the legs. The preview selector in the HUD runs the selected pose at 0.25x.

Useful tuning values are the 0.12 s action blend, walk stride amplitude (0.62 rad), knee bend (0.72 rad), body counter-sway (0.035 rad), and dodge tuck / rotation in `HumanoidAnimator.ts`. `Humanoid.setWalk` remains available to NPCs and monster bodies; town activity poses are retained and now include subtle idle breathing and gaze.

Combat timestamps, movement constants, dodge duration, invulnerability and attack damage remain owned by the existing gameplay systems.
