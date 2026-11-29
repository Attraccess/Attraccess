import json, ssl, sys, time, paho.mqtt.client as mqtt
host, serial, token, payload = sys.argv[1], sys.argv[2], open(sys.argv[3]).read().strip(), open(sys.argv[4]).read()
c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
c.username_pw_set("bblp", token); c.tls_set(cert_reqs=ssl.CERT_NONE); c.tls_insecure_set(True)
got = []
def on_msg(cl, u, m):
    d = json.loads(m.payload); p = d.get("print", {})
    if p.get("command") == "project_file" or "gcode_state" in p: got.append({k: p.get(k) for k in ("command", "result", "reason", "gcode_state", "subtask_name", "stg_cur", "print_error", "hms") if k in p})
c.on_message = on_msg
c.connect(host, 8883); c.subscribe(f"device/{serial}/report"); c.loop_start(); time.sleep(1)
c.publish(f"device/{serial}/request", payload); time.sleep(12); c.loop_stop()
for g in got[-6:]: print(g)
