"""Mounted production setup UI + real setup HTTP API; only the controller and the server around it are fixtures."""

import json
import mimetypes
import os
from pathlib import Path
import re
import unittest
from urllib.parse import urlparse
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[5]
# Keep reruns in their own directory when earlier acceptance evidence must survive.
ARTIFACTS = ROOT / os.environ.get("WAGO_BROWSER_ARTIFACTS_ROOT", "output/playwright") / "att-973-commissioning"
ADDRESS = "10.99.0.7"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("Fixture API redirects are forbidden")


class SetupDesktop(unittest.TestCase):
    viewport = {"width": 1366, "height": 900}

    def setUp(self):
        self.url = os.environ["WAGO_COMMISSIONING_FIXTURE_URL"]
        if not re.fullmatch(r"http://127\.0\.0\.1:\d+", self.url):
            raise RuntimeError("Only the runner-owned loopback API is allowed")
        self.artifacts = ARTIFACTS / type(self).__name__ / self._testMethodName
        self.artifacts.mkdir(parents=True, exist_ok=True)
        self.client = build_opener(ProxyHandler({}), NoRedirect())
        self.unexpected, self.errors = [], []
        self.control("reset")
        self.runtime = sync_playwright().start()
        self.addCleanup(self.runtime.stop)
        self.browser = self.runtime.chromium.launch(
            executable_path=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE"),
            args=["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
        )
        self.addCleanup(self.browser.close)
        mobile = self.viewport["width"] < 500
        self.context = self.browser.new_context(
            viewport=self.viewport, locale="en-US", service_workers="block", is_mobile=mobile, has_touch=mobile
        )
        self.context.route("**/*", self.route)
        self.api_log = []
        self.page = self.context.new_page()
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on("response", self.log_response)
        self.addCleanup(lambda: (self.artifacts / "api.txt").write_text("\n".join(self.api_log)))

    def tearDown(self):
        self.capture_text("final")
        self.assertEqual(self.unexpected, [])
        self.assertEqual(self.errors, [])

    def capture_text(self, name):
        """What was on screen at the end, to read a failed run."""
        self.page.screenshot(path=str(self.artifacts / f"{name}.png"), full_page=True, animations="disabled")
        (self.artifacts / f"{name}.txt").write_text(self.page.locator("body").inner_text())

    def control(self, action):
        request = Request(f"{self.url}/fixture/{action}", data=b"", method="POST")
        with self.client.open(request, timeout=15) as response:
            self.assertEqual(response.status, 200)

    def route(self, route):
        request = route.request
        url = urlparse(request.url)
        if f"{url.scheme}://{url.netloc}" != self.url:
            self.unexpected.append(f"{request.method} {request.url}")
            route.abort()
        elif url.path == "/api/mqtt/servers":
            route.fulfill(json=[{"id": 1, "name": "Isolated broker fixture"}])
        elif url.path.startswith("/api/wago/setup"):
            route.continue_()
        elif request.method == "GET" and not url.path.startswith("/api/"):
            harness = (ARTIFACTS / "harness").resolve()
            asset = (harness / url.path.lstrip("/")).resolve()
            if not asset.is_relative_to(harness) or not asset.is_file():
                asset = harness / "index.html"
            route.fulfill(path=str(asset), content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
        else:
            self.unexpected.append(f"{request.method} {request.url}")
            route.abort()

    def log_response(self, response):
        if "/api/" in response.url:
            self.api_log.append(f"{response.request.method} {urlparse(response.url).path} {response.status}")

    def button(self, name):
        return self.page.get_by_role("button", name=name, exact=True)

    def text(self, value):
        return self.page.get_by_text(value, exact=True)

    def capture(self, name):
        self.page.screenshot(path=str(self.artifacts / f"{name}.png"), full_page=True, animations="disabled")
        overflow = self.page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        self.assertLessEqual(overflow, 0, f"{name} scrolls sideways")

    def open_add_page(self, query=""):
        self.page.goto(f"{self.url}/devices/new/wago{query}")

    def choose_controller(self):
        self.page.get_by_text(f"New · {ADDRESS}").click()
        self.button("Continue").click()

    def erase(self, name="Pool house"):
        self.page.get_by_role("textbox", name="Name").fill(name)
        self.button("Erase and set up").click()

    def test_own_password_progress_reload_and_done(self):
        self.control("own-password")
        self.control("hold")
        self.open_add_page()
        # The host's add page carries the title, so the find screen starts with its instruction.
        expect(self.page.get_by_text("Connect it to power and to your network.")).to_be_visible()
        expect(self.button("Continue")).to_be_disabled()
        self.capture("find")
        self.choose_controller()
        expect(self.page.get_by_role("heading", name="This controller has its own password")).to_be_visible()
        self.page.get_by_label("Password", exact=True).fill("fixture-password")
        self.capture("password")
        self.button("Continue").click()
        expect(self.page.get_by_role("heading", name="Set up this controller?")).to_be_visible()
        self.button("Make its light blink").click()
        expect(self.text("The RUN light has blinked. Select the button again to repeat it.")).to_be_visible()
        self.capture("confirm")
        self.erase()
        expect(self.page.get_by_role("heading", name='Setting up "Pool house"')).to_be_visible()
        expect(self.page.get_by_text("Connecting to Attraccess")).to_be_visible()
        expect(self.page).to_have_url(re.compile(r"\?setup=\d+$"))
        self.capture("running")
        self.page.reload()
        expect(self.page.get_by_role("heading", name='Setting up "Pool house"')).to_be_visible()
        self.control("release")
        expect(self.page.get_by_role("heading", name='"Pool house" is ready')).to_be_visible(timeout=30_000)
        self.capture("done")
        self.button("Set up connections").click()
        expect(self.page.get_by_role("heading", name=re.compile(r"Device \d+ configuration"))).to_be_visible()

    def test_failure_details_and_try_again(self):
        self.control("fail-preparation")
        self.open_add_page()
        self.choose_controller()
        self.erase()
        expect(self.page.get_by_role("heading", name="Setup stopped halfway")).to_be_visible(timeout=30_000)
        expect(self.page.get_by_text("A service on the controller did not start.")).to_be_visible()
        self.button("Details for support").click()
        expect(self.page.get_by_text("docker-start-timeout")).to_be_visible()
        self.capture("failed")
        self.button("Try again").click()
        expect(self.page.get_by_role("heading", name='"Pool house" is ready')).to_be_visible(timeout=60_000)

    def test_stop(self):
        self.control("hold")
        self.open_add_page()
        self.choose_controller()
        self.erase()
        self.button("Stop setup").click()
        dialog = self.page.get_by_role("alertdialog")
        expect(dialog).to_contain_text("Its previous program does not come back.")
        self.capture("stop-confirmation")
        dialog.get_by_role("button", name="Stop setup", exact=True).click()
        expect(self.page.get_by_role("heading", name="Setup stopped")).to_be_visible(timeout=60_000)
        self.capture("stopped")

    def test_german_dark(self):
        self.control("fail-preparation")
        self.open_add_page("?lang=de&theme=dark")
        expect(self.page.get_by_text(f"Neu · {ADDRESS}")).to_be_visible()
        self.capture("find")
        self.page.get_by_text(f"Neu · {ADDRESS}").click()
        self.button("Weiter").click()
        expect(self.button("Löschen und einrichten")).to_be_visible()
        self.capture("confirm")
        self.page.get_by_role("textbox", name="Name").fill("Schwimmbad Untergeschoss")
        self.button("Löschen und einrichten").click()
        expect(self.button("Erneut versuchen")).to_be_visible(timeout=30_000)
        self.button("Details für den Support").click()
        self.capture("failed")


class SetupMobile(SetupDesktop):
    viewport = {"width": 375, "height": 812}


class SetupTablet(SetupDesktop):
    viewport = {"width": 768, "height": 1024}


if __name__ == "__main__":
    unittest.main()
