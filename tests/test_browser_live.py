"""Real Chromium control test: a submit handler must never fire during reviewed filling."""

import pytest

from jobbird.application_browser import fill_page
from jobbird.tailor import find_chrome


def test_real_form_never_submits(tmp_path):
    playwright = pytest.importorskip("playwright.sync_api")
    chrome = find_chrome()
    if not chrome:
        pytest.skip("Chrome not installed")
    with playwright.sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome, headless=True)
        page = browser.new_page()
        page.route("https://employer.example/**", lambda route: route.fulfill(body='''
            <form onsubmit="window.submitted=true; return false">
              <label>Name<input name="name"></label>
              <label for="schedule">Schedule</label>
              <select id="schedule"><option>Full time</option><option>Part time</option></select>
              <label>CV<input type="file"></label>
              <label>Submit<input type="submit"></label>
            </form>''', content_type="text/html"))
        page.goto("https://employer.example/application")
        pdf = tmp_path / "cv.pdf"
        pdf.write_bytes(b"%PDF-1.4 test")
        filled = fill_page(page, page.url, [{"question": "Name", "answer": "Sam"},
                                          {"question": "Schedule", "answer": "Part time"}], "CV", pdf)
        assert filled == ["Name", "Schedule", "CV"]
        assert page.get_by_label("Name").input_value() == "Sam"
        assert page.get_by_label("Schedule").input_value() == "Part time"
        assert page.get_by_label("CV").evaluate("el => el.files[0].name") == "cv.pdf"
        with pytest.raises(ValueError):
            fill_page(page, page.url, [{"question": "Submit", "answer": "yes"}])
        assert page.evaluate("window.submitted === undefined")
        browser.close()
