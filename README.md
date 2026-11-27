# Warehouse simulation

The public [warehouse demo](https://adarsh4567.github.io/warehouse-simulation/) runs the simulation in the browser. GitHub Actions runs the tests and builds the demo on pull requests and pushes to `main`. Successful pushes to `main` deploy to GitHub Pages.

To build the hosted demo locally, run `npm run build:demo` followed by `npm run preview`. The hosted build starts in autonomous mode with camera controls and the full warehouse scene. The Node bridge and terminal tasks are available in the standard local setup below.

Run with Node 22.18+ or Node 24 and npm. From this directory:

```sh
npm ci --ignore-scripts
npm run dev
```

Open the local URL printed by Vite. The warehouse opens in **Operations** for a closer look at assembly. Choose **Overview** for the whole facility and loading apron, **AS/RS racks** for the four-way shuttles, or **Transfers** for the pallet-to-tote handoff. Left-drag to orbit, right-drag or Shift + left-drag to pan in any screen direction, and scroll to zoom toward the pointer. On touch screens, drag with one finger to orbit, drag with two fingers to pan, and pinch to zoom.

## Manufacturing scenario

Two wheeled AS/RS shuttles run lengthwise and crosswise on fixed-height tracks. Each collects a carton from one of three storage berths, feeds a fixed roller incline, and returns a replenishment carton to the vacant berth. The incline brings the requested carton down to the waiting pallet. This is the demo’s assumed rack configuration.

An APT takes each pallet to the separate pallet-to-tote transfer. An AMR carries the tote to assembly, where a worker and powered tools prepare the product for its outfeed conveyor. Turquoise and amber bands identify the two supply lines. Two additional work cells receive direct kit deliveries. The 12 AMRs and 7 APTs also serve materials, packaging, and machining jobs.

Station indicators blink amber during machine cycles and show green when ready. Only robots with an assigned fleet task show a surrounding glow. The demo repeats automatically while running.

The cutaway includes a truck apron, wheeled stock carts, dispatch workstations, and blue parts bins. The production layout draws on line-side replenishment and machine-to-machine conveyance. [MiR DENSO case study](https://mobile-industrial-robots.com/cases/denso) · [Dorner manufacturing case study](https://www.dornerconveyors.com/asia/blog/custom-conveyor-system-for-medical-devices)

## Telemetry

The normal warehouse view connects to the Node.js bridge on the same origin at `/ws`. Open **Telemetry** to see the connection status. The bridge owns the RabbitMQ connection and credentials. The console continues to show `nav_msgs.Odometry`. **Pause** stops sampling and robot motion. **Disconnect** stops the WebSocket and retries. Only one browser simulator connects to the bridge at a time. Open with `?mode=demo` for the autonomous showcase, which starts offline.

Position defaults to 2.5 Hz and battery to 1 Hz. Set `VITE_ODOMETRY_HZ` and `VITE_BATTERY_HZ` to change the rates. Each rate must evenly divide the 50 Hz simulation clock. The position rate applies to the console and RabbitMQ. Position uses meters in the warehouse frame and twist uses the robot’s base frame. Battery uses Ah, hours, °C, and 0–100 percentages. Positive current means discharge and negative current means charging. Remaining time is time to empty or, while charging, time to full. The simulated packs start at 80% and the parked `AMR-10` charges at its dock. Messages generated while offline or during socket congestion are skipped.

### Run the bridge and broker

With Docker running, set a local RabbitMQ password and start Compose. Run the bridge in one terminal and `npm run dev` in another. Substitute your own URL-encoded password in `AMQP_URL`. Export the same URL in terminals that run the task CLI.

```sh
export RABBITMQ_PASSWORD='<local-password>'
docker compose up -d --wait
export AMQP_URL='amqp://warehouse:<url-encoded-local-password>@127.0.0.1:5672'
npm run bridge
```

You can also keep both variables in the ignored `.env.local` file. The bridge and task CLI load it automatically. Use `docker compose --env-file .env.local up -d --wait` to start the matching local broker.

The bridge listens on `127.0.0.1:8080` and Vite proxies `/ws` during development and preview. If you set `BRIDGE_PORT`, use the same value in the bridge and Vite terminals. Set `BRIDGE_ORIGINS` to a comma-separated list of allowed browser origins if you change the Vite host or port. For an existing broker, set `AMQP_URL` to your broker and vhost. The bridge account needs permissions to declare, bind, publish, and consume the application topology. `GET /health` on the bridge reports the broker and browser connection state.

The default `simulator` profile provisions 19 direct exchanges and 38 durable telemetry queues. Samples expire after 60 seconds in RabbitMQ. Position and battery bodies are raw Protobuf bytes with content type `application/x-protobuf`.

| Exchange example | Routing key | Queue example | Protobuf type |
| --- | --- | --- | --- |
| `robot.AMR-01` | `position` | `robot.AMR-01.position` | `combined_odom.Odometry` |
| `robot.AMR-01` | `battery` | `robot.AMR-01.battery` | `Battery` |

To inspect a message body from either queue, save the raw payload and decode it with the matching schema.

```sh
protoc -I protobuf/ros --decode=combined_odom.Odometry telemetry/Odometry.proto < position.bin
protoc -I protobuf/ros --decode=Battery telemetry/Battery.proto < battery.bin
```

### Production agent telemetry profile

The `agent` profile follows the supplied Go agent’s `conductor.go` and `rmq_publisher.go` for odometry and battery. For a later integration run, set `AMQP_PROFILE=agent`, set `AMQP_AGENT_MAP_PATH` to a JSON file, and point `AMQP_URL` at the integration vhost. Run the same `npm run bridge` entry point. The map must include all 19 simulator robot IDs and their configured agent IDs. The two entries below illustrate the format and must be filled out with the integration fleet’s IDs.

```json
{
  "AMR-01": "amr001",
  "APT-01": "apt001"
}
```

For each normalized ID, the bridge declares a durable topic exchange named `<id>.exchange`. The queue is the routing key plus `.q`. For `amr001`, the routing keys are `amr.001.odom_with_amcl` and `amr.001.uavcanRosBridge.uavcan_ros_bridge.Battery`. The agent pads numeric AMR IDs and applies general normalization to APT IDs. The bridge publishes persistent, mandatory messages with content type `application/x-protobuf`. Agent-mode messages have no per-message expiration or AMQP `type` property.

Use the agent’s schema names to decode the raw bytes.

```sh
protoc -I protobuf/ros --decode=nav_msgs.Odometry nav_msgs/Odometry.proto < position.bin
protoc -I protobuf/ros --decode=seven_robotics_msgs.Battery seven_robotics_msgs/Battery.proto < battery.bin
```

The Go agent forwards samples as ROS produces them. Verify rates, frame IDs, battery units, and values against runtime samples from a real AMR and APT before relying on them in integration tests. When live verification is authorized, confirm routing and decoding with the existing microservice consumers in an isolated vhost. The simulator profile supports terminal task testing. Production task execution still needs the fleet manager’s task body, robot-specific queue bindings, and feedback contract. The supplied agent consumes a configured queue and forwards the raw body as a ROS string on `/tasks`.

### Send tasks from the terminal

Open the [warehouse](http://127.0.0.1:5173/) and check **Telemetry** for **Connected**. AMR-02 and APT-01 wait at their lanes, and AMR-10 starts on its charging dock. The other robots continue their regular work and take fleet tasks after clearing their current dock. An assigned robot flashes its green status lights and carries a pulsing green glow until its task completes. The **Seven Fleet Manager** cloud represents fleet coordination.

**Auto-focus** follows the most recently assigned robot. Use **Angle** to switch between three-quarter, side, and overhead while tracking. Select a warehouse preset such as **Top view** to leave the tracking shot. Pan and orbit work while tracking. Scroll toward a point to zoom in small increments.

```sh
npm run tasks -- list
npm run tasks -- list APT-07
npm run tasks -- send AMR-11
npm run tasks -- send APT-07 pick
npm run tasks -- send AMR-10 move
npm run tasks -- watch
```

Every AMR and APT has a `move` preset, and it is the default when you send only a robot ID. Robots with loading docks also have `pick` and `return` presets, generated from their starting load side. Send `return` for the reverse pickup route. Names such as `amr-02-pick` also work. To send your own task, use `npm run tasks -- send path/to/task.json` or publish this JSON format directly to the durable `fleet.tasks` queue.

```json
{
  "version": 1,
  "taskId": "apt-demo-001",
  "robotId": "APT-01",
  "type": "pick_and_drop",
  "path": [{ "x": -8.6, "y": -2.2 }, { "x": -0.55, "y": -2.2 }, { "x": 7.5, "y": -2.2 }]
}
```

Waypoints are robot-base coordinates in warehouse meters. They must be within 5 cm of the selected robot’s lane. A `move` task visits every point in order and must finish outside reserved crossings. A `pick_and_drop` task runs between opposite docks with ordered loaded waypoints. If the load is at the other dock, the robot stages it at the requested dock before starting the assigned route. Linked production tasks can wait for an upstream handoff. Results report the base pose after clearing the drop dock. Parked `AMR-10` supports movement along its parking lane.

The `fleet.task-results` queue reports `accepted`, `started`, `completed`, and `rejected`. Unidentifiable invalid messages go to `fleet.tasks.invalid`. The bridge retains tasks until a terminal result is confirmed. Consumers should use unique task IDs and tolerate repeated results after a reconnect. Keep the task-mode page open to preserve robot state and session deduplication. Reloading resets the simulation, so any unfinished tasks may be dispatched again.

### Checks

Run `npm run generate:proto` to regenerate bindings, `npm test` for simulation and wire checks, and `npm run build` for the production build. With Vite running and Chrome installed, run `npm run test:browser` to verify the scene and telemetry against a WebSocket stub. On a dedicated local test broker with no simulator connected, `npm run test:live` sends move and pickup tasks through RabbitMQ and checks their results and published telemetry.

The warehouse and robots are dimensioned proxies. Asset sources and license details are in [public/assets/NOTICE.txt](public/assets/NOTICE.txt).
