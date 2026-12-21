"""Offline audit. Independent lossless fixtures, no provider calls or external Python packages."""
import base64
import json
from pathlib import Path
import random
import struct
import subprocess
import unittest
import zlib


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def png(rows):
    header = struct.pack(">IIBBBBB", len(rows[0]), len(rows), 8, 0, 0, 0, 0)
    raster = b"".join(b"\0" + bytes(row) for row in rows)
    image = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
    image += chunk(b"IDAT", zlib.compress(raster)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(image).decode()


def texture(seed):
    rng = random.Random(seed)
    tiles = [[rng.randrange(256) for _ in range(16)] for _ in range(20)]
    return [[tiles[y // 10][x // 10] for x in range(160)] for y in range(200)]


class StyleAudit(unittest.TestCase):
    def test_reused_artwork(self):
        art = texture(11)
        inset = [[36] * 320 for _ in range(400)]
        for y, row in enumerate(art):
            inset[y + 80][80:240] = row
        header = [[255 if x % 4 else 0 for x in range(160)] for _ in range(35)] + art[35:]
        cases = [art, inset, header, texture(49), texture(198)]
        program = """
          const {visuallySimilar}=require('./campaign-styles');
          const frames=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
          Promise.all(frames.map(x=>visuallySimilar(frames[0],x)))
            .then(results=>console.log(JSON.stringify(results)));
        """
        result = subprocess.run(["node", "-e", program], cwd=Path(__file__).resolve().parent,
                                input=json.dumps(list(map(png, cases))), text=True,
                                capture_output=True, check=True, timeout=20)
        self.assertEqual(json.loads(result.stdout), [True, True, True, False, False])


if __name__ == "__main__":
    unittest.main()
