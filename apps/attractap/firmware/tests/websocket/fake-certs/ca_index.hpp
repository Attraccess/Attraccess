#pragma once
// Stands in for the generated src/certs/ca_index.hpp: a list short enough to follow.
struct CACertInfo
{
    const char *name;
    const char *filename;
    const char *data;
};
static const CACertInfo ca_certificates[] = {{"A", "a.pem", "pem-a"}, {"B", "b.pem", "pem-b"}, {"C", "c.pem", "pem-c"}};
static const int CA_CERT_COUNT = 3;
