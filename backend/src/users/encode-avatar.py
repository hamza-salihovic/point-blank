"""One upload per process. Exit 65 for invalid input, stdout for the WebP."""
import io
import resource
import sys

from PIL import Image, ImageOps

resource.setrlimit(resource.RLIMIT_AS, (384 << 20, 384 << 20))
Image.MAX_IMAGE_PIXELS = int(sys.argv[1])


def encode():
    data = sys.stdin.buffer.read()
    # Every scan decodes the whole image again, and 200 KB fits thousands. Real files have about 10.
    if data.startswith(b"\xff\xd8") and data.count(b"\xff\xda") > 50:
        sys.exit(65)
    formats = ("JPEG", "PNG", "WEBP")
    with Image.open(io.BytesIO(data), formats=formats) as image:
        if image.width * image.height > Image.MAX_IMAGE_PIXELS or max(image.size) > 16384:
            sys.exit(65)
        if min(image.size) < 2 or getattr(image, "is_animated", False):
            sys.exit(65)
        image.verify()

    # verify() consumes the stream. Load all pixels before resizing.
    with Image.open(io.BytesIO(data), formats=formats) as image:
        image.load()
        image.thumbnail((512, 512), Image.Resampling.LANCZOS)
        # 16-bit grayscale: convert() would clamp everything above 255 to white instead of scaling
        if image.mode.startswith("I"):
            image = image.point(lambda value: value / 256)
        avatar = ImageOps.exif_transpose(image).convert("RGBA")
        avatar.info.clear()
        avatar.save(sys.stdout.buffer, "WEBP", quality=80)


try:
    encode()
except (Image.DecompressionBombError, OSError, SyntaxError, ValueError, MemoryError, OverflowError):
    sys.exit(65)
