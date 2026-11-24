import sys, os, re, urllib.request, ssl

PROXY = os.environ.get("DLS_PROXY", "http://127.0.0.1:7897")

def opener():
    return urllib.request.build_opener(
        urllib.request.ProxyHandler({"https": PROXY, "http": PROXY})
    )

def get(url, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return opener().open(req, timeout=timeout)

def main():
    cmd = sys.argv[1]
    if cmd == "list":
        url = sys.argv[2]
        d = get(url).read().decode("utf-8", "replace")
        links = re.findall(r'href="([^"]+)"', d)
        for l in links:
            print(l)
    elif cmd == "download":
        url, dest = sys.argv[2], sys.argv[3]
        r = get(url, timeout=120)
        total = int(r.headers.get("Content-Length") or 0)
        os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
        done = 0
        with open(dest, "wb") as f:
            while True:
                chunk = r.read(1024 * 256)
                if not chunk:
                    break
                f.write(chunk)
                done += len(chunk)
                if total:
                    pct = done * 100 // total
                    if pct % 10 == 0:
                        print("progress %d%% (%d/%d)" % (pct, done, total), flush=True)
        print("saved", dest, os.path.getsize(dest), "of", total)

if __name__ == "__main__":
    main()
