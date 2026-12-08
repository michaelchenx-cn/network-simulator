"""Browser tests against the local fixture with fake Yungu identities."""
import sys

from playwright.sync_api import expect, sync_playwright


def sign_in(context, origin, session):
    context.add_cookies([{'name': 'SESSION', 'value': session, 'url': origin}])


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

        teacher = browser.new_context()
        sign_in(teacher, origin, 'session-teacher')
        portal = teacher.new_page()
        portal.on('pageerror', lambda error: errors.append(str(error)))
        portal.goto(origin + '/teacher.html')
        portal.get_by_label('学生姓名或账号 ID').fill('示例学生甲')
        portal.get_by_role('button', name='搜索').click()
        expect(portal.locator('#submission-rows tr')).to_have_count(2)
        portal.get_by_role('button', name='查看 示例学生甲 的操作记录').first.click()
        expect(portal.get_by_role('heading', name='示例学生甲的操作记录')).to_be_visible()
        expect(portal.locator('#activity-log')).to_contain_text('ipconfig')
        assert not errors, errors
        print('Chrome: sign-in gate, retry after interruption, account isolation, and teacher audit verified')
    finally:
        browser.close()
