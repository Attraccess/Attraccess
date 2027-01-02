// How the reader asks the radio chip which build it runs. esp-hosted itself only reports its release
// (major.minor.patch), which two builds of one release share. Both sides include this (peer data messages).
#pragma once

#define ATTRACTAP_C5_MSG_BUILD_REQUEST 1
#define ATTRACTAP_C5_MSG_BUILD_REPLY 2
