"""Serve the demo locally with caching disabled, so an updated data file or script is always picked up.
Usage: python serve.py [port]   (default 8765), then open http://localhost:8765/"""
import functools, http.server, os, sys

# The open layers (app/open) and the city tiles may be read by the GeoLibre web GIS, so that
# "open in GeoLibre" works from a running demo. Nothing else is exposed to other sites.
GIS_ORIGIN = 'https://web.geolibre.app'
OPEN_PATHS = ('/open/', '/data/tk/')


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.geojson': 'application/geo+json', '.pbf': 'application/x-protobuf'}

    def cors(self):
        if self.path.startswith(OPEN_PATHS) and self.headers.get('Origin') == GIS_ORIGIN:
            self.send_header('Access-Control-Allow-Origin', GIS_ORIGIN)
            self.send_header('Vary', 'Origin')
            return True
        return False

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache, must-revalidate')
        self.cors()
        super().end_headers()

    def do_OPTIONS(self):   # preflight of a cross-origin read from the browser GIS
        ok = self.path.startswith(OPEN_PATHS) and self.headers.get('Origin') == GIS_ORIGIN
        self.send_response(204 if ok else 403)
        if ok:
            self.send_header('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', self.headers.get('Access-Control-Request-Headers', '*'))
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Access-Control-Max-Age', '600')
        self.end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app')
handler = functools.partial(NoCache, directory=root)
print(f'ShaharPulse: http://localhost:{port}/  (Ctrl+C to stop)')
http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
