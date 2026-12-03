"""Create a simulator on the current EAS image, preferring App Store screenshot sizes."""
import json
import re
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
def preference(device):
    name = device["name"]
    category = next((i for i, term in enumerate(preferred) if term in name), len(preferred))
    model = re.search(r"iPhone (\d+)|\(M(\d+)\)", name)
    generation = int(model.group(1) or model.group(2)) if model else 0
    return (category, -generation)


candidates = sorted((t for t in types if t["name"].startswith(family)), key=preference)
for runtime in ios:
    for device_type in candidates:
        result = subprocess.run(["xcrun", "simctl", "create", alias, device_type["identifier"],
                                 runtime["identifier"]], capture_output=True, text=True)
        if result.returncode == 0:
            print(f"{alias}: {device_type['name']}, {runtime['name']}")
            sys.exit(0)
sys.exit(f"No compatible {family} device type and iOS runtime on this host")
