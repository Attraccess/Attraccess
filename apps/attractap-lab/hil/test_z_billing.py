"""Balance, prices, running cost and topping up on the real reader (ATT-1570).

The lab API's SumUp is replaced by ``fake-sumup.cjs``: no payment ever leaves the API process. Every screen is
saved as ``billing-<name>.png``. The reader must keep its connection and its heap (README "Heap floors") meanwhile.
"""

import time

from test_nfc_cards import dismiss_popup, end_own_session, enroll, login, sign_out, signed_in, wait_for_usage
from test_nfc_flows import make_factory
from test_ram import Workload, tap_resource

PRICE = {"creditsPerUsage": 100, "creditsPerMinute": 25, "creditsPerOperatingMinute": 0}
NO_PRICE = dict.fromkeys(PRICE, 0)
TOP_UPS = 3


def set_prices(api, admin, resource_id, prices):
    path = f"/resources/{resource_id}/billing/configuration"
    api.call("GET", path, token=admin)  # creates the configuration of a resource that has none
    status, body = api.call("POST", path, prices, token=admin)
    assert status in (200, 201), body


def sign_in(reader, emulator, hooks):
    """Sign in as carol; a radio drop of the emulator can end a try with CARD_TIMEOUT (see test_nfc_flows.py)."""
    for attempt in range(4):
        try:
            login(reader, emulator, hooks, "carol")
            return
        except AssertionError:
            if attempt == 3:
                raise
            time.sleep(3)


def test_balance_prices_cost_and_top_up(api, admin, reader, laser, emulator, hooks, artifacts):
    console = reader["console"]
    carol = api.create_user("carol")  # a retry of this test gets the carol of the first try, with her credit

    def balance():
        status, body = api.call("GET", f"/users/{carol}/billing/balance", token=admin)
        assert status == 200, body
        return body["value"]

    status, body = api.call("POST", "/billing/sumup/configuration/api-key", {"apiKey": "lab"}, token=admin)
    assert status in (200, 201), body
    before = balance()
    status, body = api.call("POST", f"/users/{carol}/billing/transactions", {"amount": 2450}, token=admin)
    assert status in (200, 201), body
    start = balance()
    assert start == before + 2450
    status, body = api.call("POST", f"/resources/{laser['id']}/introductions/{carol}/grant", {}, token=admin)
    assert status in (200, 201), body

    def shot(name):
        hooks.screenshot().save(artifacts / f"billing-{name}.png")

    def shows(text):
        return hooks.wait_for(text, match="contains", timeout=15)

    def opens(screen, name=None):
        """Wait for a screen and the server's answer on it; its plain labels are not in the widget list."""
        hooks.wait_for(screen=screen, timeout=15)
        if name:
            time.sleep(1.5)
            shot(name)

    def back_from_top_up():
        """Wait until the reader has left the top-up for the resource page or the list; return that screen."""
        deadline = time.monotonic() + 15
        while (screen := hooks.screen()) not in ("ResourceDetailsScreen", "ResourceListScreen"):
            if time.monotonic() > deadline:
                raise TimeoutError(f"Waited 15s to leave the top-up; still on {screen!r}")
            time.sleep(0.3)
        return screen

    make_factory(api, emulator, "carol")
    enroll(api, admin, reader, emulator, carol, "carol")
    set_prices(api, admin, laser["id"], PRICE)
    try:
        with Workload("billing", console, artifacts) as workload:
            sign_in(reader, emulator, hooks)
            connected = console.mark()
            shows("1,00 EUR")
            shot("list")
            tap_resource(hooks, "Lab Laser")
            hooks.wait_for("Use resource", timeout=10)
            hooks.tap_text("EUR", "contains")  # the card with the price
            opens("BillingTableScreen", "prices")
            hooks.tap_text("€")
            opens("BalanceScreen", "balance")
            for round_number in range(1, TOP_UPS + 1):
                first = round_number == 1
                hooks.tap_text("Top up balance", timeout=10)
                opens("TopUpAmountsScreen", "amounts" if first else None)
                hooks.tap_text("20 EUR", timeout=10)
                opens("PaymentWaitScreen", "pay" if first else None)
                hooks.wait_for("OK", timeout=30)
                if first:
                    shot("topped-up")
                assert balance() == start + 2000 * round_number, f"round {round_number}, start {start}"
                workload.sample()
                hooks.tap_text("OK")
                # OK returns to the resource page if a resource is still selected, else to the list. Only the
                # list has the € (ATT-1595), so leave the resource page by its back button.
                if back_from_top_up() == "ResourceDetailsScreen":
                    hooks.tap_text("\uf053", timeout=10)  # the chevron-left back button has no caption
                    opens("ResourceListScreen")
                hooks.tap_text("€", timeout=10)
                opens("BalanceScreen")
            shot("balance-after")
            sign_out(hooks)
            time.sleep(2)
            assert not [widget for widget in hooks.widgets()["widgets"] if "EUR" in widget["text"]]

            sign_in(reader, emulator, hooks)
            tap_resource(hooks, "Lab Laser")
            hooks.tap_text("Use resource", timeout=10)
            wait_for_usage(api, admin, laser["id"], lambda usage: usage is not None)
            shows("approx. 1,25 EUR")
            shot("details-cost")
            hooks.tap_text("approx.", "contains", timeout=10)  # the card with the running cost
            opens("BillingTableScreen", "cost")
            sign_out(hooks)
            sign_in(reader, emulator, hooks)
            tap_resource(hooks, "Lab Laser")
            end_own_session(hooks)
            wait_for_usage(api, admin, laser["id"], lambda usage: usage is None)
            time.sleep(2)
            dismiss_popup(hooks)
            if signed_in(hooks):
                sign_out(hooks)
        assert "Secure session established" not in console.since(connected), "the reader lost its connection"
    finally:
        emulator.command("remove")
        set_prices(api, admin, laser["id"], NO_PRICE)
        make_factory(api, emulator, "carol")
