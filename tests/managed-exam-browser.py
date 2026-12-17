"""Browser tests against the local fixture with fake Yungu identities."""
import csv
import sys

from playwright.sync_api import expect, sync_playwright


def sign_in(context, origin, session):
    context.add_cookies([{'name': 'SESSION', 'value': session, 'url': origin}])

def download_rows(page, label):
    with page.expect_download() as pending:
        page.get_by_role('link', name=label).click()
    download = pending.value
    assert download.suggested_filename.endswith('.csv')
    with download.path().open(encoding='utf-8-sig', newline='') as saved:
        return list(csv.DictReader(saved))

def set_exam_visibility(page, hidden):
    page.evaluate("""hidden => {
        window.examTestHidden = hidden;
        document.dispatchEvent(new Event('visibilitychange'));
    }""", hidden)


origin, executable = sys.argv[1:]
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=executable)
    try:
        context = browser.new_context()
        exam = context.new_page()
        errors = []
        exam.on('pageerror', lambda error: errors.append(str(error)))
        exam.on('dialog', lambda dialog: dialog.accept())
        exam.goto(origin + '/?exam=1')
        expect(exam.get_by_role('link', name='使用云谷账号登录')).to_be_visible()
        expect(exam.get_by_role('button', name='开始测试')).to_have_count(0)
        sign_in(context, origin, 'session-a')
        exam.reload()
        expect(exam.locator('#exam-content')).to_contain_text('示例学生甲')
        exam.get_by_role('button', name='开始测试').click()
        exam.get_by_role('button', name='PC1 终端').click()
        cli = exam.locator('.term-win.active input')
        cli.fill('ipconfig')
        cli.press('Enter')
        expect(exam.locator('.term-win.active .term-output')).to_contain_text('192.168.10.10')
        exam.get_by_role('button', name='验证').click()
        exam.route('**/api/exam/submissions', lambda route: route.abort(), times=1)
        exam.get_by_role('button', name='完成测试').click()
        expect(exam.get_by_role('button', name='重试提交')).to_be_visible()
        exam.get_by_role('button', name='重试提交').click()
        expect(exam.locator('#exam-content')).to_contain_text('操作记录已归档')
        exam.get_by_role('button', name='评分').click()
        expect(exam.locator('#exam-score')).to_have_text('总分 1 / 5')
        exam.reload()
        expect(exam.locator('#exam-score')).to_have_text('总分 1 / 5')

        other = browser.new_context()
        sign_in(other, origin, 'session-b')
        other_page = other.new_page()
        other_page.goto(origin + '/teacher.html')
        expect(other_page.get_by_role('status')).to_have_text('当前云谷账号没有查阅权限。')
        expect(other_page.get_by_role('table')).to_be_hidden()
        expect(other_page.get_by_role('link', name='导出筛选结果（CSV）')).to_be_hidden()

        teacher = browser.new_context(accept_downloads=True)
        sign_in(teacher, origin, 'session-teacher')
        portal = teacher.new_page()
        portal.on('pageerror', lambda error: errors.append(str(error)))
        portal.goto(origin + '/teacher.html')
        portal.get_by_label('学生姓名或账号 ID').fill('示例学生甲')
        portal.get_by_role('button', name='搜索').click()
        expect(portal.locator('#submission-rows tr')).to_have_count(2)
        filtered = download_rows(portal, '导出筛选结果（CSV）')
        assert {row['学生姓名'] for row in filtered} == {'示例学生甲'}
        assert len({row['提交编号'] for row in filtered}) == 2
        portal.get_by_role('button', name='查看 示例学生甲 的操作记录').first.click()
        expect(portal.get_by_role('heading', name='示例学生甲的操作记录')).to_be_visible()
        expect(portal.locator('#activity-log')).to_contain_text('ipconfig')
        single = download_rows(portal, '导出本次操作记录（CSV）')
        assert len({row['提交编号'] for row in single}) == 1
        assert any(row['命令'] == 'ipconfig' for row in single)
        assert single[0]['操作序号'] == '1'
        assert all(row['操作时间（北京时间）'] for row in single)

        rule = portal.get_by_role('checkbox', name='离开考试页面两次后自动交卷')
        rule.check()
        portal.get_by_role('button', name='保存设置').click()
        expect(portal.locator('#rule-status')).to_have_text('设置已保存，对新开始的考试生效。')
        monitored = other.new_page()
        monitored.on('pageerror', lambda error: errors.append(str(error)))
        # Headless tabs need explicit visibility changes to test the browser event handler.
        monitored.add_init_script("""Object.defineProperty(document, 'hidden', {
            get: () => window.examTestHidden === true
        });""")
        monitored.goto(origin + '/?exam=1')
        expect(monitored.locator('#exam-content')).to_contain_text('离开考试页面达到两次会自动交卷')
        monitored.get_by_role('button', name='开始测试').click()
        monitored.get_by_role('button', name='PC1 终端').click()
        cli = monitored.locator('.term-win.active input')
        cli.fill('ipconfig')
        cli.press('Enter')
        monitored.get_by_role('button', name='验证').click()
        expect(monitored.get_by_role('heading', name='为 PC2 配置 IP 地址')).to_be_visible()
        set_exam_visibility(monitored, True)
        set_exam_visibility(monitored, True)
        set_exam_visibility(monitored, False)
        expect(monitored.locator('#exam-status')).to_contain_text('已离开考试页面 1 次')
        monitored.reload()
        expect(monitored.get_by_role('heading', name='为 PC2 配置 IP 地址')).to_be_visible()
        rule.uncheck()
        portal.get_by_role('button', name='保存设置').click()
        expect(rule).to_be_enabled()
        set_exam_visibility(monitored, True)
        set_exam_visibility(monitored, False)
        expect(monitored.get_by_role('heading', name='离开考试页面达到两次，已结束测试')).to_be_visible()
        expect(monitored.locator('#exam-content')).to_contain_text('操作记录已归档')
        expect(monitored.get_by_role('button', name='完成测试')).to_have_count(0)
        monitored.get_by_role('button', name='评分').click()
        expect(monitored.locator('#exam-score')).to_have_text('总分 1 / 5')
        monitored.reload()
        expect(monitored.get_by_role('heading', name='离开考试页面达到两次，已结束测试')).to_be_visible()
        portal.get_by_role('button', name='返回提交列表').click()
        portal.get_by_label('学生姓名或账号 ID').fill('示例学生乙')
        portal.get_by_role('button', name='搜索').click()
        expect(portal.locator('#submission-rows tr')).to_have_count(3)
        portal.get_by_role('button', name='查看 示例学生乙 的操作记录').first.click()
        expect(portal.get_by_role('table', name='逐题停顿（秒）')).to_contain_text('未作答')
        expect(portal.locator('#activity-log')).to_contain_text('离开考试页面')
        cut_rows = download_rows(portal, '导出本次操作记录（CSV）')
        assert all(row['交卷方式'] == '切页达到上限' for row in cut_rows)
        assert {row['本题切页次数'] for row in cut_rows if row['题号'] == '2'} == {'2'}
        assert not errors, errors
        print('Chrome: CSV downloads, configurable rule, first warning, reload, automatic submission, and teacher timing verified')
    finally:
        browser.close()
