#!/usr/bin/env python3
"""
Turns tools/trusted-cas.pem, the certificate authorities a reader trusts, into the C++ sources in src/certs/ the
firmware compiles in. Run it once before `idf.py`; build_firmwares.py runs it itself.
"""

import re
from pathlib import Path

FIRMWARE_DIR = Path(__file__).resolve().parent.parent
SOURCE_FILE = FIRMWARE_DIR / "tools" / "trusted-cas.pem"
OUTPUT_DIR = FIRMWARE_DIR / "src" / "certs"

# As in Mozilla's bundle: the name, a line of "=", the certificate.
ENTRY = re.compile(
    r"^([^\n#]+)\n=+\n(-----BEGIN CERTIFICATE-----\n.+?\n-----END CERTIFICATE-----)$", re.MULTILINE | re.DOTALL
)


def parse_certificates(text):
    certificates = ENTRY.findall(text)
    if not certificates or len(certificates) != text.count("-----BEGIN CERTIFICATE-----"):
        raise SystemExit(f"{SOURCE_FILE}: every certificate needs its name and a line of '=' above it")
    return certificates


def file_name(name):
    """The name the firmware stores to find the authority again; it must not change for an existing one."""
    safe = re.sub(r"[^\w\s-]", "", name)
    return re.sub(r"[-\s]+", "_", safe).lower() + ".pem"


def index_header(count):
    declarations = "\n".join(f"extern const char ca_cert_{i:02d}_data[];" for i in range(count))
    return f"""#pragma once

// Generated from tools/trusted-cas.pem

#define CA_CERT_COUNT {count}

struct CACertInfo {{
    const char* name;
    const char* filename;
    const char* data;
}};

{declarations}

extern const CACertInfo ca_certificates[CA_CERT_COUNT];
"""


def data_source(certificates):
    data = "\n".join(
        f'const char ca_cert_{i:02d}_data[] = R"CERT(\n{pem}\n)CERT";\n' for i, (_, pem) in enumerate(certificates)
    )
    rows = "\n".join(
        f'    {{"{name}", "{file_name(name)}", ca_cert_{i:02d}_data}},' for i, (name, _) in enumerate(certificates)
    )
    return f"""#include "ca_index.hpp"

{data}
const CACertInfo ca_certificates[CA_CERT_COUNT] = {{
{rows}
}};
"""


def write_if_changed(path, content):
    if path.exists() and path.read_text() == content:
        return
    path.write_text(content)
    print(f"Wrote {path.relative_to(FIRMWARE_DIR)}")


def main():
    certificates = parse_certificates(SOURCE_FILE.read_text())
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    write_if_changed(OUTPUT_DIR / "ca_index.hpp", index_header(len(certificates)))
    write_if_changed(OUTPUT_DIR / "ca_data.cpp", data_source(certificates))
    print(f"{len(certificates)} certificate authorities")


if __name__ == "__main__":
    main()
