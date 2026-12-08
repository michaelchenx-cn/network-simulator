"""Browser regression for the five-step practical test."""
import argparse
import json
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser-executable')
    args = parser.parse_args()
    url = (Path(__file__).resolve().parents[1] / 'index.html').as_uri() + '?exam=1'
    options = {'executable_path': args.browser_executable} if args.browser_executable else {}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**options)
        try:
            context = browser.new_context(viewport={'width': 1440, 'height': 920}, accept_downloads=True)
            page = context.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('dialog', lambda dialog: dialog.accept())
            page.goto(url)
            page.wait_for_load_state('networkidle')
            page.evaluate("localStorage.setItem('ns.topo', 'keep practice data')")
            get_button = lambda name: page.get_by_role('button', name=name, exact=True)
            status = page.locator('#exam-status')
            verify = get_button('验证')
            step = page.locator('#exam-content h3')
            terminal = page.locator('.term-win.active input')
            output = page.locator('.term-win.active .term-output')

            def command(line, result=None):
                terminal.fill(line)
                terminal.press('Enter')
                if result:
                    expect(output).to_contain_text(result)
                    expect(terminal).to_be_editable()

            def configure(address, mask=None):
                get_button('打开 PC2 属性').click()
                page.locator('#exam-ip').fill(address)
                if mask:
                    page.locator('#exam-mask').select_option(mask)
                get_button('保存配置').click()

            expect(page.locator('#exam-clock')).to_have_text('30:00')
            get_button('开始测试').click()
            expect(get_button('帮助')).to_be_hidden()
            started = json.loads(page.evaluate("sessionStorage.getItem('ns.exam.v1')"))
            assert started['deadline'] - started['startedAt'] == 30 * 60 * 1000
            expect(page.locator('#canvas .dev-node')).to_have_count(8)
            expect(page.locator('#canvas [data-id="exam-pc1"]')).not_to_contain_text('192.168.10.10')
            verify.click()
            expect(step).to_have_text('查看 PC1 的 IP 地址')
            get_button('PC1 终端').click()
            command('ipconfig unknown', '192.168.10.10')
            verify.click()
            expect(step).to_have_text('查看 PC1 的 IP 地址')
            command('ipconfig /all', '物理地址')
            expect(output).not_to_contain_text('输入 help')
            verify.click()
            expect(step).to_have_text('为 PC2 配置 IP 地址')

            configure('192.168.10.10')
            expect(status).to_contain_text('未被占用')
            verify.click()
            expect(step).to_have_text('为 PC2 配置 IP 地址')
            configure('192.168.40.0', '255.255.255.0')
            expect(status).to_contain_text('未被占用')
            configure('192.168.40.0', '255.255.0.0')
            verify.click()
            expect(step).to_have_text('验证两台 PC 连通')
            configure('192.168.10.25', '255.255.0.0')
            get_button('PC2 终端').click()
            command('ping -n 1 192.168.10.10', '统计信息')
            verify.click()
            expect(step).to_have_text('验证两台 PC 连通')
            configure('192.168.10.25', '255.255.255.0')
            get_button('PC2 终端').click()
            command('cls')
            command('ping -n 1 192.168.10.10', '统计信息')
            verify.click()
            expect(step).to_have_text('追踪到 PC3 的路径')

            hop = page.locator('#exam-hop')
            trace_start = page.evaluate("sessionStorage.getItem('ns.exam.v1')")
            verify.click()
            expect(step).to_have_text('追踪到 PC3 的路径')
            expect(status).to_have_text('未通过验证。')
            expect(hop).to_have_count(0)
            get_button('PC2 终端').click()
            command('tracert 192.168.10.10', '跟踪完成')
            verify.click()
            expect(hop).to_have_count(0)
            command('cls')
            command('tracert 192.168.20.20', '跟踪完成')
            expect(hop).to_have_count(0)
            verify.click()
            expect(status).to_have_text('验证通过。')
            expect(hop).to_be_focused()
            get_button('下一题').click()
            expect(step).to_have_text('追踪到 PC3 的路径')
            hop.fill('3')
            page.reload()
            expect(hop).to_have_value('3')
            expect(page.locator('#canvas [data-id="exam-pc2"]')).to_contain_text('192.168.10.25')
            hop.press('Enter')
            expect(step).to_have_text('比较 TCP 连接表')
            expect(status).to_have_text('已记录作答。')

            def netstat_ports(test_page):
                cli = test_page.locator('.term-win.active input')
                cli.fill('cls')
                cli.press('Enter')
                cli.fill('netstat -an')
                cli.press('Enter')
                netstat = test_page.locator('.term-win.active .term-output')
                expect(netstat).to_contain_text('ESTABLISHED')
                return set(re.findall(r'192\.168\.10\.25:(\d+)\s+192\.168\.20\.30:23\s+ESTABLISHED',
                                      netstat.inner_text()))

            def compare_connections(test_page, observe_first=True):
                press = lambda name: test_page.get_by_role('button', name=name, exact=True).click()
                press('建立测试连接')
                expect(test_page.locator('#exam-status')).to_have_text('第一条连接已建立。')
                before = netstat_ports(test_page) if observe_first else set()
                press('新增一条连接')
                expect(test_page.locator('#exam-status')).to_have_text('两条连接已建立。')
                after = netstat_ports(test_page)
                assert len(after) == 2
                if observe_first:
                    assert len(before) == 1 and before < after
                    original, = before
                    added, = after - before
                else:
                    original, added = sorted(after, key=int)
                test_page.locator('#exam-first-port').fill(original)
                test_page.locator('#exam-port').fill(added)
                test_page.locator('#exam-state').fill('ESTABLISHED')

            compare_connections(page, observe_first=False)
            verify.click()
            expect(status).to_have_text('未通过验证。')
            get_button('重置连接').click()
            compare_connections(page)
            page.locator('#exam-state').fill('LISTENING')
            verify.click()
            expect(status).to_have_text('未通过验证。')
            page.locator('#exam-state').fill('established')
            page.reload()
            expect(page.locator('#exam-state')).to_have_value('established')
            verify.click()
            expect(page.locator('#exam-content')).to_contain_text('已完成全部步骤')
            get_button('完成测试').click()
            expect(page.locator('#exam-score')).to_have_count(0)
            get_button('评分').click()
            expect(page.locator('#exam-score')).to_have_text('总分 5 / 5')
            with page.expect_download() as download:
                get_button('下载操作记录').click()
            report = json.loads(download.value.path().read_text())
            assert report['score'] == 5 and report['reason'] == 'manual'
            assert {'command', 'command-result', 'config-saved', 'connected', 'verified', 'hop-answered', 'submitted'} <= {
                entry['type'] for entry in report['operations']
            }
            assert page.evaluate("localStorage.getItem('ns.topo')") == 'keep practice data'
            print('✓ Five steps, comparing connection snapshots, reload, scoring and operation export')

            for hop_answer, trace, expected_score in [('999', True, 4), ('3', False, 3)]:
                trial = context.new_page()
                try:
                    trial.on('pageerror', lambda error: errors.append(str(error)))
                    trial.on('dialog', lambda dialog: dialog.accept())
                    trial_start = json.loads(trace_start)
                    if not trace:
                        trial_start['answers']['hop'] = hop_answer
                    trial.add_init_script(f"sessionStorage.setItem('ns.exam.v1', {json.dumps(json.dumps(trial_start))})")
                    trial.goto(url)
                    trial.wait_for_load_state('networkidle')
                    if trace:
                        trial.get_by_role('button', name='PC2 终端', exact=True).click()
                        cli = trial.locator('.term-win.active input')
                        cli.fill('tracert 192.168.20.20')
                        cli.press('Enter')
                        expect(trial.locator('.term-win.active .term-output')).to_contain_text('跟踪完成')
                    trial.get_by_role('button', name='验证', exact=True).click()
                    if trace:
                        expect(trial.locator('#exam-status')).to_have_text('验证通过。')
                        trial.locator('#exam-hop').fill(hop_answer)
                        trial.get_by_role('button', name='下一题', exact=True).click()
                        expect(trial.locator('#exam-content h3')).to_have_text('比较 TCP 连接表')
                        expect(trial.locator('#exam-status')).to_have_text('已记录作答。')
                        compare_connections(trial)
                    else:
                        expect(trial.locator('#exam-hop')).to_have_count(0)
                        expect(trial.locator('#exam-content h3')).to_have_text('追踪到 PC3 的路径')
                    trial.get_by_role('button', name='完成测试', exact=True).click()
                    trial.get_by_role('button', name='评分', exact=True).click()
                    expect(trial.locator('#exam-score')).to_have_text(f'总分 {expected_score} / 5')
                finally:
                    trial.close()
            print('✓ A verified trace allows an incorrect answer to advance without credit; an unverified guess cannot advance')

            get_button('重新测试').click()
            get_button('开始测试').click()
            get_button('PC1 终端').click()
            command('ipconfig', '192.168.10.10')
            verify.click()
            page.evaluate("Date.now = () => JSON.parse(sessionStorage.getItem('ns.exam.v1')).deadline + 1")
            expect(step).to_have_text('时间到，测试已结束')
            expect(page.locator('#exam-clock')).to_have_text('00:00')
            assert page.locator('#bottom').evaluate('(element) => element.inert')
            get_button('评分').click()
            expect(page.locator('#exam-score')).to_have_text('总分 1 / 5')
            assert not errors, errors
            print('✓ Deadline stops the attempt and preserves earned points')
        finally:
            browser.close()


if __name__ == '__main__':
    main()
