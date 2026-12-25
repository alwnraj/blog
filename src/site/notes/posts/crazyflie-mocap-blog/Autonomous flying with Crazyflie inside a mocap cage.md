---
title: Autonomous flying w/ Crazyflie inside a mocap cage
created: 2026-12-25T00:00:00.000Z
description: >-
  Building an autonomous 3.16 m/s figure-eight controller for a Crazyflie 2.1
  Brushless inside an OptiTrack mocap cage.
dg-publish: true
permalink: /notes/crazyflie-mocap-blog/
tags:
  - crazyflie
  - robotics
  - mocap
---

> *I thought flying a figure-eight would be a trajectory problem. Instead, I had to work backward—from a curve to a hover, from a hover to a takeoff, and from a takeoff to proving what the coordinates even meant—before pushing a palm-sized drone to **3.16 m/s**.*

Bitcraze already ships a figure-eight example for the Crazyflie. When Dr. Baidya handed me a palm-sized quadcopter for a LARRI project and pointed me at our OptiTrack motion-capture cage, I assumed the job was mostly geometry: measure the cage corners, fit the curve inside the net, upload the trajectory, and watch it fly.

That assumption died on contact with the hardware. Over the next several months the drone sat silently on the floor while scripts announced `"taking off"`, skated sideways before reaching ankle height, dropped out of camera view while printing totally believable coordinates, and fooled me into praising an assist controller that had never actually turned on.

| Peak Speed (fast loop) | Largest Clean Loop | One-Button Mission | First Solid Hover |
| :--- | :--- | :--- | :--- |
| **3.16 m/s** (2.13 m/s median · Jul 21) | **8.40 × 5.40 m** (0 stale · Aug 5) | **37.35 s** end-to-end (Aug 11) | **64 s** / 10.6 cm max drift (Jul 8) |

![cf-aug10-autonomous-figure8-dark.png](/img/user/posts/crazyflie-mocap-blog/assets/cf-aug10-autonomous-figure8-dark.png)

*Where the story lands: an actual August 10 autonomous mission recorded from OptiTrack. Blue is the measured mocap trail; dashed orange is the moving X/Y target; red is the aircraft back at origin after landing at `(-0.07, +0.02, +0.04) m`. (Original light Matplotlib PNGs are kept in `assets/original/`.)*

> [!note]+ Table of Contents
> 1. [[#1. Two very different ways to close the loop|Two very different ways to close the loop]]
> 2. [[#2. Three lies the software told me before we ever hovered|Three lies the software told me before we ever hovered]]
> 3. [[#3. You can't fix a bad takeoff with a smaller figure-eight|You can't fix a bad takeoff with a smaller figure-eight]]
> 4. [[#4. From the first loop to 3.16 m/s|From the first loop to 3.16 m/s]]
> 5. [[#5. One-button autonomy exposed every transition I used to fudge|One-button autonomy exposed every transition I used to fudge]]
> 6. [[#6. What I'd do on Day 1 in a new mocap cage|What I'd do on Day 1 in a new mocap cage]]

---

## 1. Two very different ways to close the loop

Before changing a single PID gain, you need a crisp picture of where code runs and what each packet means. Our **Crazyflie 2.1 Brushless** had **no onboard positioning deck**. On its own, the STM32 flight controller has an IMU—enough to stay level, nowhere near enough to hold a spot in a room. Position comes from overhead OptiTrack cameras running Motive, streamed over VRPN to my laptop, and bridged over a 2 Mbit/s Crazyradio dongle.

Here is the distinction that would have saved me weeks if I'd internalized it on Day 1: **sending mocap to the drone tells it where it is, not where to go.** Calling `cf.extpos.send_extpos(x, y, z)` feeds an *observation* into the onboard Extended Kalman Filter. Commanding motion is a separate pipe—and you actually have a major architectural choice about where the outer position loop should live.

```mermaid
flowchart TB
  subgraph Room["1. Flight Cage (OptiTrack)"]
    direction LR
    MK["Optical Markers"] --> CAM["OptiTrack Cameras"] --> MOT["Motive<br/>Rigid Body"]
  end
  subgraph Host["2. Laptop (Python)"]
    direction LR
    VRPN["VRPN Receiver<br/>freshness + frame"] --> LOOP["Control &<br/>Mission Logic"] --> CFLIB["cflib<br/>CRTP packets"]
  end
  subgraph CF["3. Crazyflie 2.1 Brushless"]
    direction LR
    NRF["nRF51<br/>Radio"] <-->|Syslink| STM["STM32F405<br/>EKF + Stabilizer"] --> M["4x Brushless<br/>Motors"]
  end
  Room -->|Network VRPN| Host
  Host <-->|Crazyradio 2M| CF
```

Most tutorials push you straight toward the **onboard High-Level Commander**: stream external poses to the EKF, upload a polynomial trajectory, call `takeoff()`, and let the firmware fly. It looks clean in 40 lines of Python—until the drone launches sideways into the net and you have no idea whether the blame belongs to VRPN axis signs, quaternion conventions, EKF divergence, or high-level planner scaling.

Our real breakthrough came when we switched to a **laptop-assisted outer loop**. The onboard STM32 kept doing what it is rock-solid at—high-rate attitude stabilization and motor mixing—while Python owned the outer X/Y, yaw, and altitude math and streamed raw `send_setpoint(roll, pitch, yawrate, thrust)` at 50 Hz. Every sign flip, velocity term, clamp, and state transition lived right where I could log and inspect it.

> [!success]+ Architecture A — Laptop-assisted outer loop (what worked)
>
> ```mermaid
> flowchart LR
>   MC["Fresh Mocap<br/>x, y, z, yaw"] --> PY["Python Outer Loop<br/>PD + Velocity FF + Z PID"]
>   TGT["Moving Target<br/>Hover or Fig-8"] --> PY
>   PY -->|"roll, pitch, yawrate, thrust<br/>50 Hz"| ATT["Onboard Attitude<br/>and Rate Loop"]
>   IMU["Onboard IMU"] --> ATT --> MIX["Motor Mixing"]
> ```
>
> **Why it broke the logjam:** Zero hidden EKF-frame surprises. Every position error, velocity derivative, clamp, and mode flag lands in one CSV row right next to the exact `send_setpoint(r, p, y, t)` command sent over radio.

> [!warning]- Architecture B — Onboard High-Level Commander (click to expand initial route)
>
> ```mermaid
> flowchart LR
>   MC["Mocap Pose"] -->|"send_extpos /<br/>send_extpose"| EKF["Onboard EKF<br/>State Estimator"]
>   IMU["Onboard IMU"] --> EKF
>   PLAN["Uploaded Poly4D<br/>go_to / takeoff"] --> POS["Onboard Position<br/>Controller"]
>   EKF --> POS --> ATT["Onboard Attitude<br/>and Rate Loop"] --> MIX["Motor Mixing"]
> ```
>
> **Why it bit us early:** Clean API (`send_extpos()` + `takeoff()`), opaque failure modes. When takeoff rushed 38 cm sideways, we couldn't tell if the EKF disagreed with Motive or if the planner was fighting a wrong world frame.

---

## 2. Three lies the software told me before we ever hovered

The hardest bugs in this project didn't throw stack traces. They printed cheerful progress messages while physical reality quietly did something else. Before getting anywhere near closed-loop flight, we tripped over basic plumbing traps:
- `/dev/input/js0` turned out to be my laptop's Melfas touchscreen while the Logitech F310 sat in a dead USB port.
- High-level scripts printed `"taking off"` while the drone sat motionless because `commander.enHighLevel = 1` hadn't been enabled.
- A whole afternoon of low-lift debugging ended when we noticed the propellers on our Crazyflie 2.1 Brushless were installed wrong.

Once the motors actually produced lift, three deeper measurement traps took over.

### Trap 1: "Mocap is connected" tells you nothing about your axes

Copying an example script also copies its silent coordinate assumptions. One inherited file had a `-90°` X-rotation helper that its direct VRPN callback never called; another UDP path swapped Y and Z; a third forwarded raw numbers untouched.

Even after fixing the room axes, the aircraft's body frame rotates with yaw $\psi$:

$$\begin{bmatrix} e_{x,\text{body}} \\ e_{y,\text{body}} \end{bmatrix} = \begin{bmatrix} \cos\psi & \sin\psi \\ -\sin\psi & \cos\psi \end{bmatrix} \begin{bmatrix} e_{x,\text{world}} \\ e_{y,\text{world}} \end{bmatrix}$$

A fixed target along World `+X` requires pure forward pitch when facing `0°`, mixed pitch and roll at `+55°`, and *reverse* pitch at `180°`—so a flipped heading sign turns stabilizing feedback into a flyaway into the net.

![cf-world-to-body-rotation.svg](/img/user/posts/crazyflie-mocap-blog/assets/cf-world-to-body-rotation.svg)

> [!tip]- Want to scrub the heading angle live?
> Open the standalone interactive slider widget in your browser: [yaw-rotation-lab.html](widgets/yaw-rotation-lab.html)

Even months later, after an Ubuntu reinstall in October, this exact assumption snuck back in. A position-hold plot looked like the Crazyflie had rocketed `2.17 m` straight up toward the ceiling—even though I watched it stay ankle-high and drift forward. Pushing the unpowered drone 22 cm toward the front moved raw `+Z`; lifting it 20 cm moved raw `+Y` by `+0.201 m`. Motive's active stream was Y-up, not Z-up. Re-rendering the exact same log under the corrected axis map flattened the "2.17 m climb" into `2.168 m` of horizontal travel and `6.9 cm` of vertical change.

![cf-oct21-reframed-forward-drift-dark.png|440](/img/user/posts/crazyflie-mocap-blog/assets/cf-oct21-reframed-forward-drift-dark.png) ![cf-oct21-height-hold-dark.png|440](/img/user/posts/crazyflie-mocap-blog/assets/cf-oct21-height-hold-dark.png)

*Left: the October 21 log after fixing the axis map (`front = raw +Z`, `up = raw +Y`)—a phantom 2.17 m climb turned into flat forward drift. Right: once the stale world-frame quaternion was fixed too, the 3 ft vertical climb and return tracked straight up and down the target axis.*

### Trap 2: A stationary hover and a dead camera look identical

Our early scripts checked if mocap was alive by waiting one second and checking whether coordinates changed by more than 1 mm. That fails in both directions: a rock-solid hover moves less than 1 mm, and when the drone wandered into an OptiTrack blind spot on the left side of the cage, VRPN kept quietly serving the *last-known pose*. Plausible coordinates on screen proved nothing. We had to track **frame-counter advancement** and **pose age** explicitly—and treat any pose older than `0.30 s` as stale.

![cf-stale-vs-fresh-mocap.svg](/img/user/posts/crazyflie-mocap-blog/assets/cf-stale-vs-fresh-mocap.svg)

### Trap 3: The flight that felt great was actually me flying

On June 3, after flipping correction signs and smoothing out sharp gains, a flight finally felt locked-in. I was ready to celebrate—until we opened the CSV. The column for active X/Y assistance had **zero rows**. The target had never locked. Meanwhile, the raw joystick column had **1,666 rows** of my own roll and pitch stick inputs. I had subconsciously been flying the drone steady and giving my code the credit.

From that afternoon on, every script logged four columns separately: *raw pilot input*, *active assist mode*, *assist contribution*, and *actual outgoing setpoint*.

```mermaid
flowchart LR
  A["Receive-only VRPN<br/>radio closed"] --> B{"Frame count<br/>~50 Hz?"}
  B -- No --> STOP1["Fix Motive /<br/>markers"]
  B -- Yes --> C["Hand-push test<br/>+X, +Y, +Z"]
  C --> D["Level yaw sweep<br/>no tilt"]
  D --> E["Split CSV logs<br/>pilot vs assist"]
  E --> F["Ready for<br/>powered hop"]
```

*Every check up to the last box happens with the propellers off. If pushing forward doesn't increase local `+X`, tuning gains only makes the crash faster.*

---

## 3. You can't fix a bad takeoff with a smaller figure-eight

Through June I kept making the figure-eight smaller and slower, hoping the drone would calm down. It didn't. One reviewed launch had already skated `38 cm` sideways before it even cleared the takeoff-height gate. The curve wasn't the problem—we didn't have a reliable hover yet.

The fix was dividing the work cleanly: **give the pilot one job, and let Python measure the rest.** I controlled raw takeoff thrust with the keyboard (`R` ramped smoothly to ready thrust `34,000`, then small `Up` taps to lift off), while the laptop handled X/Y position hold and yaw hold using fresh mocap. Near the floor, tilt authority stayed capped at `1°–2°` so horizontal corrections wouldn't drag the landing skids across the mat, then ramped smoothly to `12°` above `12 cm`.

On July 8, it finally clicked: a **64-second low hold**, fresh mocap the entire time, zero safety trips, and `10.6 cm` max horizontal drift. Pressing `F` didn't even launch the figure-eight because peak height was only `7.3 cm` against the `12 cm` gate—and for once, that was fine. We had a bounded, measured hover we could actually build on.

### Height turned out to be its own control problem

Raw thrust is an acceleration command, not an altitude setting: the drone keeps climbing after you release `Up`, battery voltage sags over a flight, and banking sideways steals vertical lift. So we added a dedicated 3 ft (`0.9144 m`) height helper on the `T` key.

Crucially, pressing `F` to start the figure-eight didn't just check height—it gated on **both** height error ($|e_z| \le 0.12\text{ m}$) and vertical speed ($|v_z| \le 0.08\text{ m/s}$). Crossing 3 feet while still climbing at 0.4 m/s isn't a hover; starting a path mid-climb just hands the figure-eight a vertical disturbance on frame one.

> [!warning] A safety stop shouldn't cause the crash
> Early on, an exception or boundary guard zeroed thrust immediately—turning a protective check into a 1-meter drop onto the floor. We split stops into three distinct behaviors:
> 1. **Normal return-and-land** (`F`)
> 2. **Controlled mocap-guided safety descent** at `0.20 m/s` (`Q` or automatic guard)
> 3. **Deliberate immediate motor cut** reserved strictly for `Space`

```mermaid
stateDiagram-v2
  [*] --> Preflight: Fresh mocap + zero thrust
  Preflight --> LowHold: R + Up liftoff (XY/Yaw assist)
  LowHold --> HeightClimb: T pressed (target 0.914 m)
  HeightClimb --> Settled3ft: err_z ≤ 12cm and vz ≤ 0.08 m/s
  Settled3ft --> Figure8: F pressed (capture origin)
  Figure8 --> ReturnHome: Loop done or F pressed
  ReturnHome --> Touchdown: Within 12cm + ground contact
  Touchdown --> [*]

  LowHold --> SafetyDescent: Guard or Q
  HeightClimb --> SafetyDescent: Guard or Q
  Figure8 --> SafetyDescent: Stale over 3.5s or cage limit
  SafetyDescent --> [*]: 0.20 m/s descent
```

---

## 4. From the first loop to 3.16 m/s

On July 13, the pieces came together. The height helper settled at `0.911 m`, `F` locked the current hover point as the curve center (instead of asking the drone to jump toward a pre-takeoff guess), and the Crazyflie traced a full `5.40 × 5.33 m` figure-eight in `48.45 s` before returning home and logging `return_home_landing_complete`.

Then I wanted speed—and that's where the real control engineering began. Cranking up the nominal path-clock multiplier didn't automatically make the drone fly faster; at first it made flights choppier and slower because lagging behind the target tripped our error governor into slamming the brakes. Unlocking a clean **3.16 m/s** peak on July 21 took four coupled fixes.

```mermaid
flowchart TB
  NOM["Nominal Clock<br/>up to 5.70x"] --> GOV["Error + Cage<br/>Governor"]
  ERR["Tracking Error +<br/>Cage Margin"] --> GOV
  GOV --> GEN["Cubic Figure-8<br/>Target Pos + Vel"]
  GEN --> XY["X/Y PD + 0.70<br/>Velocity FF"]
  POSE["Fresh Mocap<br/>spike-filtered vel"] --> XY
  XY --> CLAMP["26 deg Airborne<br/>Tilt Clamp"]
  CLAMP --> BANK["Bank-Angle Thrust<br/>Comp (cap +3400)"]
  ZPID["Altitude PID"] --> BANK
  BANK --> OUT["50 Hz Attitude<br/>+ Thrust Setpoint"]
```

*Notice what the governor slows: **only the path clock**. On the 3.16 m/s run, the nominal clock was set to `5.70×`, yet the governor deliberately held applied progress below `3.0×` for 81% of samples so tracking error and cage margin always won.*

### 1. Velocity feedforward & spike-filtered velocity

A pure PD position controller can only move forward *after* it falls behind the target. Adding **moving-target velocity feedforward** (`0.70` scale) let the controller lean into the curve proactively instead of constantly playing catch-up. Alongside it, velocity plausibility filtering clamped single-frame mocap spikes above `5.0 m/s` horizontally (or `2.0 m/s` vertically) so one noisy optical packet wouldn't turn into a violent derivative kick.

### 2. Changing the geometry instead of fighting the gains

At higher speeds, the Crazyflie looked like it hit an invisible speed bump every time it crossed the center of the figure-eight. Looking at the target equation showed why: our earlier standing figure-eight used a signed quadratic $y(\theta) = B \cdot \sin(\theta)|\sin(\theta)|$. Its position and velocity were continuous through the center, but its **vertical acceleration $\ddot{y}(\theta)$ jumped discontinuously from $+2$ to $-2$** right at $\theta = 180^\circ$.

Switching a single exponent to the cubic profile kept the exact same center and extents while driving vertical acceleration smoothly to $0$ at the crossing:

$$x(\theta) = x_0 + A \sin(2\theta), \qquad y(\theta) = y_0 + B \sin^3(\theta)$$

![cf-cubic-vs-quadratic-crossing.svg](/img/user/posts/crazyflie-mocap-blog/assets/cf-cubic-vs-quadratic-crossing.svg)

*Live pure-SVG comparison: watch the moving dot hit the red acceleration cliff at `180°` on the left while gliding smoothly through zero on the right.*

> [!tip]- Want to scrub phase θ manually or pause at 180°?
> Open the standalone interactive curve lab: [center-crossing-lab.html](widgets/center-crossing-lab.html)

### 3. Bank-angle thrust compensation (so fast turns don't sink)

Raising the airborne tilt cap from `12°` to `26°` let the drone corner much harder—and immediately made it lose altitude in every turn. Thrust points perpendicular to the rotor plane, so tilting by roll $\phi$ and pitch $\theta$ reduces vertical lift by $\cos\phi \cos\theta$. Instead of waiting for the altitude PID integral to wind up after dropping 15 cm, we fed forward the exact geometric compensation right in the 50 Hz loop:

$$\Delta T_{\text{tilt}} = \operatorname{clamp}\!\left(T_{\text{base}}\left(\frac{1}{\cos\phi\cos\theta} - 1\right),\; 0,\; 3400\right)$$

```python
# mocap_manual_thrust_assisted_figure8.py
def figure8_target(center_x, center_y, elapsed_s, radius_x, radius_y):
    phase = 2.0 * math.pi * ((elapsed_s % FIGURE8_PERIOD_S) / FIGURE8_PERIOD_S)
    return (
        center_x + 0.5 * radius_x * math.sin(2.0 * phase),
        center_y + radius_y * math.sin(phase) ** 3,  # zero accel at center crossing
    )

# Preserve vertical support when banking hard (up to 26 deg airborne)
vertical_support = math.cos(math.radians(roll_cmd)) * math.cos(math.radians(pitch_cmd))
tilt_comp = clamp(
    thrust * (1.0 / vertical_support - 1.0),
    0.0,
    3400.0,  # FIGURE8_TILT_THRUST_COMPENSATION_LIMIT_RAW
)
```

![cf-bank-angle-lift-loss.svg](/img/user/posts/crazyflie-mocap-blog/assets/cf-bank-angle-lift-loss.svg)

> [!tip]- Want to test different bank angles interactively?
> Open the standalone bank-angle calculator: [bank-angle-lab.html](widgets/bank-angle-lab.html)

### 4. Your mocap volume is not a rectangle

Probing each axis at 3 ft height gave generous corridors: `5.0 m` forward, `4.5 m` back, `3.0 m` left, and `3.5 m` right. Instinct says you now have a `9.5 × 6.5 m` rectangle to fly in.

Nope. Diagonal corner probes—and walking the unpowered drone into all four corners until Motive dropped out for 3 seconds—proved the optical coverage envelope is noticeably chamfered. Every ceiling camera looks inward; combining max forward with max sideways lands right in the dead wedge where marker visibility collapses.

![cf-optitrack-cage-coverage.svg](/img/user/posts/crazyflie-mocap-blog/assets/cf-optitrack-cage-coverage.svg)

*Plotted directly from the July 17 axis probes, chair-height corner dropout survey, and August 5 logs. Forward is `+X` (right), Left is `+Y` (top). The `8.40 × 5.40 m` figure-eight passed cleanly at `1.25×`, but pushing speed to `1.375×` drifted slightly outward at the back-right lobe and hit the exact optical blind spot at `(-3.75, -1.84) m`.*

| Milestone | Mode | Loop Size | Speed (p50 / peak) | Peak Target Err | Outcome |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Jul 8** | Manual thrust + X/Y hold | Point hold | — | `0.108 m` | 64 s low hold, 0 safety drops |
| **Jul 13** | Assisted + 3 ft helper | `5.40 × 5.33 m` | `48.45 s` loop | `0.494 m` | First full loop + return & land |
| **Jul 21** | Fast compact assisted | `~5.4 × 5.4 m` | `2.13 / 3.16 m/s` | `0.86 m` | 0 stale, cubic crossing, tilt comp |
| **Aug 5** | One-button expanded | `8.40 × 5.40 m` | `1.33 / 2.43 m/s` | `0.50 m` | 0 stale, 0% tilt cap, clean return |
| **Aug 11** | One-button fast branch | Expanded loop | `24.17 s` loop | Clean track | **37.35 s** end-to-end mission |

---

## 5. One-button autonomy exposed every transition I used to fudge

Wrapping the manual sequence into a one-button autonomous script (`F` for one loop, `G` for continuous laps) exposed every subtle handoff I had been smoothing over by hand:

- **Climb outliers:** One differentiated mocap spike reported `0.742 m/s` right between two `~0.20 m/s` samples and tripped the `0.60 m/s` climb guard—so the climb guard needed a `0.12 s` persistence window.
- **Touchdown quality:** Early autonomous landings looked clean from across the room until CSV review showed motors cutting `3.4 cm` above the floor while dropping at `0.57 m/s`. Tightening touchdown confirmation brought the cut down to `2 mm` at `0.068 m/s`.
- **Hidden mode mismatch:** Logs showed our "altitude-controlled" manual return had actually been running a raw-thrust ramp with height assist turned off.

### Fresh tracking does not mean you recovered the route

The nastiest autonomous bug showed up on August 4 during a `0.82 s` dropout. When fresh poses returned, the aircraft was completely fine—except the path clock had jumped from `5.47 s` to `9.01 s`, snapping the desired target **2.49 meters ahead** on the curve. One fresh frame triggered an instant violent lurch.

Recovering a *measurement* and recovering *route progress* are separate problems. The fix was a bounded `1.20 s` level coast (holding the preceding vertical support so the drone doesn't drop), followed by a strict phase-relock check: only rejoin the curve if the fresh pose sits within `0.55 m` of the next `1.50 m` of track, while keeping the locked launch origin completely immutable.

```mermaid
sequenceDiagram
  participant MC as OptiTrack / VRPN
  participant CTL as Mission Controller
  participant PATH as Path Clock & Relock
  MC-->>CTL: Fresh pose at t = 5.47 s
  CTL->>PATH: Advance target smoothly
  Note over MC,PATH: Optical dropout — pose age exceeds 0.30 s stale threshold
  CTL->>CTL: Bounded 1.20 s level coast (hold last vertical support)
  MC-->>CTL: Fresh pose resumes
  CTL->>PATH: Project pose onto next 1.50 m of curve only
  alt Within 0.55 m of continuation
    PATH-->>CTL: Relock phase + restore 0.30 m lead
  else Farther away or gap over 1.20 s
    PATH-->>CTL: Abort fast rejoin -> guarded return / descent
  end
```

> [!note] Clean flights don't prove untested recovery paths
> Our cleanest `37.35 s` run on August 11 had zero dropouts—which meant it proved the nominal mission, *not* the recovery branch. Never give an unexercised code path credit for a clean flight.

---

## 6. What I'd do on Day 1 in a new mocap cage

If you're connecting a Crazyflie (or any micro-quad) to OptiTrack for the first time, skip the temptation to run the full trajectory demo on day one:

1. **Inspect tracking with the radio closed.** Build a receive-only VRPN tracer first and verify ~50 Hz updates across the room before Crazyradio, firmware, or arming enter the picture.
2. **Push the unpowered drone by hand along `+X`, `+Y`, `+Z`—and do a level yaw sweep.** Physical movement is the only ground truth for coordinate frames. Re-run this 60-second check after any Motive update, marker move, or OS reinstall.
3. **Check frame counters and pose age, never coordinate movement.** VRPN happily serves the last-known pose after optical loss. Gate every control loop on monotonically advancing frame IDs and strict pose age (`< 0.30 s`).
4. **Log pilot input, active assist flags, and actual outgoing setpoints separately.** A flight that looks great on video can be your own thumbs compensating for a controller that never locked.
5. **Prove a boring hover and gate every transition on velocity, not time.** Require both position error *and* low vertical/horizontal speed before handing off from takeoff to path tracking.
6. **Survey diagonal corners, and make safety descent a real flight mode.** Axis corridor caps overestimate corner camera coverage, and automatic guards should bring the aircraft down gently rather than cutting thrust mid-air.

What stuck with me most wasn't any single PID gain or polynomial formula—it was how ruthless hardware is about separating what you *requested*, what your sensors *reported*, and what the robot *actually did*. Once I built small tools to verify each link in that chain on its own, the figure-eight stopped feeling like luck and started behaving like engineering.
