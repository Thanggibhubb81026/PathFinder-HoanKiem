"""Open a local instance without interfering with any other project on port 5000."""

import threading
import webbrowser
from werkzeug.serving import make_server
from app import app, load_graph


def main():
    load_graph()
    # Bind first, then open the correct URL even if another app is already running.
    with make_server("127.0.0.1", 0, app, threaded=True) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print(f"\nPathFinder AI: {address}\nNhan Ctrl+C de dung.\n", flush=True)
        opener = threading.Timer(0.4, webbrowser.open, args=(address,))
        opener.daemon = True
        opener.start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            opener.cancel()


if __name__ == "__main__":
    main()
