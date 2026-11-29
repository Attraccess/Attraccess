import json, ssl, sys, time, paho.mqtt.client as mqtt
host, serial, token, minutes = sys.argv[1], sys.argv[2], open(sys.argv[3]).read().strip(), float(sys.argv[4])
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.username_pw_set("bblp", token); c.tls_set(cert_reqs=ssl.CERT_NONE); c.tls_insecure_set(True)
state = {"fatal": False, "last": None, "layer": None}
def on_msg(cl, u, m):
    p = json.loads(m.payload).get("print", {})
    if "gcode_state" in p: state["last"] = p["gcode_state"]
    if "layer_num" in p: state["layer"] = p["layer_num"]
    for h in p.get("hms", []) or []:
        if (h.get("attr"), h.get("code")) == (83886848, 65546) and not state["fatal"]:
            state["fatal"] = True
            cl.publish(f"device/{serial}/request", json.dumps({"print": {"command": "pause", "sequence_id": "0"}}))
            print(time.strftime("%H:%M:%S"), "FATAL 0500_0300_0001_000A seen, pause sent", p.get("stg_cur"), flush=True)
    if p.get("print_error") not in (None, 0): print(time.strftime("%H:%M:%S"), "print_error", p.get("print_error"), flush=True)
c.on_message = on_msg
c.connect(host, 8883); c.subscribe(f"device/{serial}/report"); c.loop_start()
c.publish(f"device/{serial}/request", json.dumps({"pushing": {"command": "pushall", "sequence_id": "0"}}))
t0 = time.time()
while time.time() - t0 < minutes * 60 and not state["fatal"] and state["last"] not in ("FAILED", "FINISH"):
    time.sleep(5)
c.loop_stop()
print(time.strftime("%H:%M:%S"), "watch end: state", state)
