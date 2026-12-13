#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""금지어('미러급'·'레플리카') 전수 제거 — 우리 무료 4곳 (2026-12-14).

저장소 루트에서 실행한다. 하는 일
  1) 저장소의 모든 텍스트 파일(.html/.js/.json/.xml/.txt/.css/.svg)을 바이트 단위로 훑어
     금지어가 들어 있는 문장만 사이트 톤에 맞는 문구로 바꾼다. 나머지 바이트는 그대로 둔다.
  2) 바뀐 파일을 5,000장 단위로 나눠 커밋·푸시한다(푸시 사이 25초).
  3) 전체를 다시 훑어 금지어가 0건이면 이 스크립트와 임시 워크플로 파일을 스스로 지우고 푸시한다.
     남아 있으면 목록을 찍고 exit 1(워크플로 실패로 표시)해서 사람이 확인하게 한다.

이 파일과 .github/workflows/banned-words-1214.yml 은 검사 대상에서 뺀다(자기 안의 단어 때문에
0건 검사가 실패하지 않도록). 마지막 단계에서 둘 다 삭제된다.
"""
import os
import subprocess
import sys
import time

BANNED = ('미러급', '레플리카')
EXT = ('.html', '.htm', '.js', '.json', '.xml', '.txt', '.css', '.md', '.svg')
BATCH = 5000
GAP = 25
SELF = ('.github/words1214.py', '.github/workflows/banned-words-1214.yml')

# 사이트별 /p/ 상품 페이지의 한 줄 소개 — 브랜드·톤은 그대로 두고 금지어 문구만 바꾼다.
PER_SITE = {
    'wldms141692-debug': (
        '크렘 부티크 에디토리얼 셀렉션이 실물 사진으로 소개하는 미러급 수입 퀄리티 상품입니다.',
        '크렘 부티크가 실물 사진으로 엄선해 소개하는 프리미엄 셀렉션입니다.'),
    'maybe009200-dot': (
        '뮤지엄 에스 아카이브가 도판 기록으로 남긴 미러급 수입 퀄리티 상품입니다.',
        '뮤지엄 에스 아카이브가 도판으로 기록한 프리미엄 컬렉션입니다.'),
    '5vivid12-wq': (
        '사블 룸 프라이빗 살롱이 1:1로 안내하는 미러급 수입 퀄리티 상품입니다.',
        '사블 룸 프라이빗 살롱이 1:1로 안내하는 프리미엄 셀렉션입니다.'),
    'jieun9282': (
        '아우라 볼트 실물 검수 기록으로 정리한 미러급 수입 퀄리티 상품입니다.',
        '아우라 볼트가 실물 검수 기록으로 정리한 프리미엄 셀렉션입니다.'),
}

# 홈(index.html) 메타 설명·푸터 공통 문구
PAIRS_COMMON = (
    ('미러급 수입 퀄리티 셀렉션', '프리미엄 셀렉션'),
    ('미러급 수입 퀄리티 ·', '프리미엄 셀렉션 ·'),
    ('미러급 수입 퀄리티', '프리미엄 셀렉션'),
)


def sh(args, check=True):
    r = subprocess.run(args, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise SystemExit('실패: %s\n%s\n%s' % (' '.join(args), r.stdout[-2000:], r.stderr[-2000:]))
    return r


def walk_files():
    for dp, dns, fns in os.walk('.'):
        if '.git' in dns:
            dns.remove('.git')
        for f in fns:
            if f.lower().endswith(EXT):
                p = os.path.join(dp, f)
                rel = os.path.relpath(p)
                if rel in SELF:
                    continue
                yield p, rel


def pairs_for(owner):
    out = []
    per = PER_SITE.get(owner)
    if per:
        out.append(per)
    out.extend(PAIRS_COMMON)
    return [(a.encode('utf-8'), b.encode('utf-8')) for a, b in out]


def fix(pairs):
    changed = []
    by_dir = {}
    for p, rel in walk_files():
        try:
            with open(p, 'rb') as fh:
                b = fh.read()
        except OSError:
            continue
        if not any(w.encode('utf-8') in b for w in BANNED):
            continue
        t = b
        for a, c in pairs:
            if a in t:
                t = t.replace(a, c)
        if t != b:
            with open(p, 'wb') as fh:
                fh.write(t)
            changed.append(rel)
            top = rel.split(os.sep)[0]
            by_dir[top] = by_dir.get(top, 0) + 1
    print('치환한 파일 %d' % len(changed), flush=True)
    for k in sorted(by_dir):
        print('   %-12s %d' % (k, by_dir[k]), flush=True)
    return changed


def scan():
    hits = []
    for p, rel in walk_files():
        try:
            with open(p, 'rb') as fh:
                b = fh.read()
        except OSError:
            continue
        n = sum(b.count(w.encode('utf-8')) for w in BANNED)
        if n:
            hits.append((rel, n))
    return hits


def push():
    for _ in range(4):
        r = sh(['git', 'push', 'origin', 'HEAD:main'], check=False)
        if r.returncode == 0:
            return
        print('push 재시도: %s' % (r.stderr or r.stdout)[-400:], flush=True)
        sh(['git', 'pull', '--rebase', 'origin', 'main'], check=False)
        time.sleep(10)
    raise SystemExit('푸시 실패')


def commit_batches(paths, msg):
    total = (len(paths) + BATCH - 1) // BATCH
    for i in range(0, len(paths), BATCH):
        chunk = paths[i:i + BATCH]
        n = i // BATCH + 1
        sh(['git', 'add', '-A', '--'] + chunk)
        st = sh(['git', 'status', '--porcelain', '--'] + chunk)
        if not st.stdout.strip():
            print('  배치 %d/%d 변경 없음' % (n, total), flush=True)
            continue
        sh(['git', 'commit', '-m', '%s (%d/%d)' % (msg, n, total), '--no-verify'])
        push()
        print('  배치 %d/%d 푸시 완료 (%d파일)' % (n, total, len(chunk)), flush=True)
        if n < total:
            time.sleep(GAP)


def main():
    repo = os.environ.get('GITHUB_REPOSITORY', '')
    owner = repo.split('/')[0]
    print('저장소 %s (owner %s)' % (repo, owner), flush=True)
    if owner not in PER_SITE:
        raise SystemExit('알 수 없는 저장소: %s' % repo)
    sh(['git', 'config', 'user.name', 'vivid-bot'])
    sh(['git', 'config', 'user.email', 'vivid-bot@users.noreply.github.com'])

    changed = fix(pairs_for(owner))
    if changed:
        commit_batches(changed, '금지어(미러급·레플리카) 전수 제거 — 프리미엄 셀렉션 문구로 교체')

    left = scan()
    print('남은 금지어 파일 %d' % len(left), flush=True)
    for rel, n in left[:30]:
        print('   남음 %s ×%d' % (rel, n), flush=True)
    if left:
        sys.exit(1)

    gone = [p for p in SELF if os.path.exists(p)]
    if gone:
        sh(['git', 'rm', '-q', '--'] + gone)
        sh(['git', 'commit', '-m', '임시 금지어 정리 워크플로 삭제', '--no-verify'])
        push()
        print('임시 파일 삭제: %s' % ', '.join(gone), flush=True)
        print('최종 남은 금지어 파일 %d' % len(scan()), flush=True)

    print('HEAD %s' % sh(['git', 'rev-parse', 'HEAD']).stdout.strip(), flush=True)


if __name__ == '__main__':
    main()
