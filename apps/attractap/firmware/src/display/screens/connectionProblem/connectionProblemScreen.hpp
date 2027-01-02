#pragma once

#include <functional>
#include <string>

#include "../../../connection_help/cause.hpp"
#include "../../shared/btSetupStatus.hpp"
#include "../../shared/buttonError.hpp"
#include "../IScreen.hpp"

// Why the reader does not connect (ATT-2064), or why it reads no cards: the cause in plain words, the configured
// address, what to do next, and a QR code to the matching section of the documentation. The application decides when it
// shows; the reader keeps trying behind it.
class ConnectionProblemScreen : public IScreen
{
public:
    struct Content
    {
        connection_help::Cause cause = connection_help::Cause::None;
        std::string server;    // as configured, with port; not shown for causes that have nothing to do with it
        bool useSSL = false;
        std::string wifi;      // name of the configured Wi-Fi, for the network cause
        bool retrying = false; // "Try again" was pressed and has no answer yet
        bool offerBluetooth = false;

        bool operator==(const Content &) const = default;
    };

    // Cheap while nothing changed: the application calls it on every pass.
    void show(const Content &content);

    void setOnRetryCallback(std::function<void()> callback) { onRetry = std::move(callback); }
    void setOnOpenSettingsCallback(std::function<void()> callback) { onOpenSettings = std::move(callback); }
    void setOnBluetoothHelpCallback(std::function<void()> callback) { onBluetoothHelp = std::move(callback); }
    // The Bluetooth help could not start (not enough memory).
    void showBluetoothError();

    void init() override;
    void loop() override;
    void onScreenLeave() override { bluetoothError.clear(); }
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "ConnectionProblemScreen"; }
    void destroy() override;

private:
    lv_obj_t *screen = nullptr;
    lv_obj_t *retryButton = nullptr;
    lv_obj_t *retryLabel = nullptr;
    lv_obj_t *bluetoothButton = nullptr;
    Content content;
    std::string language; // the link and its QR code lead to the page in this language
    std::function<void()> onRetry;
    std::function<void()> onOpenSettings;
    std::function<void()> onBluetoothHelp;
    ButtonError bluetoothError;
    BtSetupStatus bluetoothStatus;

    void build();
    void buildButtons();
    void refreshRetry();
    void refreshBluetooth();
};
