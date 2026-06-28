"""
CarbEngine — System-Wide Activity Monitor Service
===================================================
Privacy-safe background service that tracks:
  - Global mouse click COUNT (no position/target data)
  - Global keystroke COUNT (no key content logged)
  - System-wide network I/O (total bytes via psutil)
  - System idle time (seconds since last input)

Communicates with Electron frontend via WebSocket on localhost.
All data stays local. No sensitive information is captured.
"""

import asyncio
import json
import signal
import sys
import time
import threading

import psutil
from pynput import mouse, keyboard
import websockets

# ── Shared State (thread-safe via lock) ──
lock = threading.Lock()
state = {
    "clicks": 0,
    "keystrokes": 0,
    "net_baseline_rx": 0,
    "net_baseline_tx": 0,
    "monitoring": False,
    "last_input_time": time.time(),
}

# ── Global Listeners ──
mouse_listener = None
keyboard_listener = None


# ══════════════════ INPUT LISTENERS ══════════════════

def on_click(x, y, button, pressed):
    """Increment click counter on press events only. No position data stored."""
    if pressed:
        with lock:
            if state["monitoring"]:
                state["clicks"] += 1
                state["last_input_time"] = time.time()


def on_press(key):
    """Increment keystroke counter. Key value is NOT stored."""
    with lock:
        if state["monitoring"]:
            state["keystrokes"] += 1
            state["last_input_time"] = time.time()


def start_listeners():
    """Start global mouse and keyboard listeners in background threads."""
    global mouse_listener, keyboard_listener
    mouse_listener = mouse.Listener(on_click=on_click)
    keyboard_listener = keyboard.Listener(on_press=on_press)
    mouse_listener.start()
    keyboard_listener.start()


def stop_listeners():
    """Stop global input listeners."""
    global mouse_listener, keyboard_listener
    if mouse_listener:
        mouse_listener.stop()
        mouse_listener = None
    if keyboard_listener:
        keyboard_listener.stop()
        keyboard_listener = None


# ══════════════════ NETWORK STATS ══════════════════

def get_network_counters():
    """Get total system-wide bytes sent/received."""
    counters = psutil.net_io_counters()
    return counters.bytes_recv, counters.bytes_sent


def reset_network_baseline():
    """Capture current network counters as the session baseline."""
    rx, tx = get_network_counters()
    with lock:
        state["net_baseline_rx"] = rx
        state["net_baseline_tx"] = tx


def get_network_delta():
    """Calculate bytes transferred since monitoring started."""
    rx, tx = get_network_counters()
    with lock:
        delta_rx = max(0, rx - state["net_baseline_rx"])
        delta_tx = max(0, tx - state["net_baseline_tx"])
    return delta_rx, delta_tx


# ══════════════════ IDLE DETECTION ══════════════════

def get_idle_seconds():
    """Seconds since last global mouse/keyboard input."""
    with lock:
        return time.time() - state["last_input_time"]


# ══════════════════ WEBSOCKET SERVER ══════════════════

connected_clients = set()


async def handler(websocket):
    """Handle a single WebSocket client connection."""
    connected_clients.add(websocket)
    print(f"[CarbEngine] Client connected. Total: {len(connected_clients)}")
    try:
        async for message in websocket:
            try:
                data = json.loads(message)
                cmd = data.get("command")

                if cmd == "start":
                    with lock:
                        state["clicks"] = 0
                        state["keystrokes"] = 0
                        state["monitoring"] = True
                        state["last_input_time"] = time.time()
                    reset_network_baseline()
                    start_listeners()
                    await websocket.send(json.dumps({
                        "type": "status", "status": "started"
                    }))
                    print("[CarbEngine] Monitoring started.")

                elif cmd == "stop":
                    with lock:
                        state["monitoring"] = False
                    stop_listeners()
                    await websocket.send(json.dumps({
                        "type": "status", "status": "stopped"
                    }))
                    print("[CarbEngine] Monitoring stopped.")

                elif cmd == "ping":
                    await websocket.send(json.dumps({"type": "pong"}))

            except json.JSONDecodeError:
                pass
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        connected_clients.discard(websocket)
        print(f"[CarbEngine] Client disconnected. Total: {len(connected_clients)}")


async def broadcast_loop():
    """Broadcast current stats to all connected clients every ~1 second."""
    while True:
        await asyncio.sleep(1)
        if not connected_clients:
            continue

        with lock:
            monitoring = state["monitoring"]
            clicks = state["clicks"]
            keystrokes = state["keystrokes"]

        if not monitoring:
            continue

        delta_rx, delta_tx = get_network_delta()
        idle_sec = get_idle_seconds()

        # Calculate current speeds (bytes/sec) using psutil's per-second counters
        try:
            net_io = psutil.net_io_counters()
            # We'll track speed separately by sampling
            pass
        except Exception:
            pass

        payload = json.dumps({
            "type": "data",
            "clicks": clicks,
            "keystrokes": keystrokes,
            "net_rx": delta_rx,
            "net_tx": delta_tx,
            "idle_seconds": round(idle_sec, 1),
        })

        # Send to all connected clients
        disconnected = set()
        for ws in connected_clients:
            try:
                await ws.send(payload)
            except websockets.exceptions.ConnectionClosed:
                disconnected.add(ws)
        connected_clients.difference_update(disconnected)


async def main():
    """Start WebSocket server on localhost:18923."""
    port = 18923
    print(f"[CarbEngine] Monitor service starting on ws://localhost:{port}")

    # Handle graceful shutdown
    stop_event = asyncio.Event()

    def shutdown_handler():
        stop_listeners()
        stop_event.set()

    # Platform-safe signal handling
    try:
        loop = asyncio.get_event_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, shutdown_handler)
    except (NotImplementedError, AttributeError):
        # Windows doesn't support add_signal_handler
        pass

    async with websockets.serve(handler, "localhost", port):
        print(f"[CarbEngine] Monitor service ready on ws://localhost:{port}")
        # Start the broadcast loop
        broadcast_task = asyncio.create_task(broadcast_loop())
        try:
            await stop_event.wait()
        except (KeyboardInterrupt, SystemExit):
            pass
        finally:
            broadcast_task.cancel()
            stop_listeners()
            print("[CarbEngine] Monitor service shut down.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        stop_listeners()
        print("\n[CarbEngine] Shutdown complete.")
