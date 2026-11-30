"""Create a simulator on the current EAS image, preferring App Store screenshot sizes."""
import json
import subprocess
import sys


def simctl(*args):
    return subprocess.check_output(["xcrun", "simctl", *args], text=True)


family = sys.argv[1]
if family not in ("iPhone", "iPad"):
    sys.exit("Expected iPhone or iPad")
alias = f"EletriGO {family}"
runtimes = json.loads(simctl("list", "runtimes", "-j"))["runtimes"]
ios = sorted((r for r in runtimes if r["isAvailable"] and ".iOS-" in r["identifier"]),
             key=lambda r: tuple(map(int, r["version"].split("."))), reverse=True)
types = json.loads(simctl("list", "devicetypes", "-j"))["devicetypes"]
preferred = ("Pro Max", "Plus") if family == "iPhone" else ("Pro 13", "Pro (12.9", "Air 13")
candidates = [t for t in reversed(types) if t["name"].startswith(family)]
candidates.sort(key=lambda t: next((i for i, term in enumerate(preferred) if term in t["name"]), len(preferred)))
for runtime in ios:
    for device_type in candidates:
        result = subprocess.run(["xcrun", "simctl", "create", alias, device_type["identifier"],
                                 runtime["identifier"]], capture_output=True, text=True)
        if result.returncode == 0:
            print(f"{alias}: {device_type['name']}, {runtime['name']}")
            sys.exit(0)
sys.exit(f"No compatible {family} device type and iOS runtime on this host")
