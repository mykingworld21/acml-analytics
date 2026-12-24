"""Opens the web app in Safari with the invented data from test-data.js, unlocks it and draws every tab.
Usage: test-safari.py <url> <folder for screenshots> <expected status>. Needs selenium and `safaridriver --enable`."""
import sys
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

url, out, status = sys.argv[1:]
driver = webdriver.Safari()
try:
    print("Safari", driver.capabilities["browserVersion"])
    driver.set_window_size(1400, 900)
    driver.get(url)
    wait = WebDriverWait(driver, 60)
    wait.until(lambda d: d.execute_script(
        "const f = document.querySelector('iframe.shown'); return f && f.contentDocument.getElementById('status').textContent === arguments[0]", status))
    driver.switch_to.frame(driver.find_element(By.CSS_SELECTOR, "iframe.shown"))
    driver.find_element(By.ID, "pass").send_keys("only for testing")
    driver.save_screenshot(out + "/safari-locked.png")
    driver.find_element(By.ID, "unlock").click()
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, ".riskrow"))
    driver.save_screenshot(out + "/safari-dashboard.png")
    for tab in ["risks", "heat", "news", "pending", "decisions", "sources", "dashboard"]:
        driver.find_element(By.CSS_SELECTOR, f"nav [data-tab={tab}]").click()
        assert driver.find_element(By.CSS_SELECTOR, "nav [aria-current]").get_attribute("data-tab") == tab
        assert len(driver.find_element(By.ID, "view").text) > 60, tab
    driver.find_element(By.CSS_SELECTOR, ".riskrow").click()
    assert driver.find_element(By.ID, "sheet").is_displayed()
    driver.save_screenshot(out + "/safari-detail.png")
    print("Safari: unlocking, every tab and risk details work")
finally:
    driver.quit()
