import urllib.request, json, sys
spec = json.loads(urllib.request.urlopen("http://127.0.0.1:8000/api/v1/openapi.json").read().decode())
schemas = spec["components"]["schemas"]
keywords = sys.argv[1:] if len(sys.argv) > 1 else ["ResourceCreate","ExchangeRate","Convert","SLARuleCreate","ManualShipmentCreate","ExceptionCreate"]
for name in sorted(schemas):
    if any(w.lower() in name.lower() for w in keywords):
        s = schemas[name]
        print("===", name, "required=", s.get("required"))
        for k, v in s.get("properties", {}).items():
            print(" ", k, ":", v.get("type") or v.get("$ref") or "anyOf")
