import Link from "next/link";

export function Footer() {
  return (
    <footer className="footer">
      <div className="shell footer-grid">
        <div>
          <div className="footer-brand">파도스토리</div>
          <p>산지의 오늘을 식탁까지 정직하게 연결합니다.</p>
          <div className="footer-sns" aria-label="SNS">
            <a className="footer-sns-instagram" href="https://www.instagram.com/padostory/" target="_blank" rel="noopener noreferrer" aria-label="파도스토리 인스타그램 (새 탭)">Instagram <span aria-hidden="true">↗</span></a>
            <a className="footer-sns-kakao" href="https://pf.kakao.com/_xfZexon" target="_blank" rel="noopener noreferrer" aria-label="파도스토리 카카오채널 (새 탭)">카카오채널 <span aria-hidden="true">↗</span></a>
          </div>
        </div>
        <div>
          <strong>고객센터</strong>
          <Link className="phone" href="/support#contact">010-3128-7775</Link>
          <p>평일 10:00~18:00<br />주말 및 공휴일 휴무 (문자가능)</p>
        </div>
        <div className="company-info">
          <strong>사업자정보</strong>
          <p>상호명: 주식회사 네보라 (브랜드: 파도스토리)<br />대표자: 강다일 · 사업자등록번호: 197-81-03727<br />통신판매업신고번호: 제2025-부산중구-0163호<br />사업장 주소: 부산광역시 중구 중앙대로116번길 13, 902호(중앙동4가)<br />고객센터: 010-3128-7775</p>
          <Link href="/support#privacy-outsourcing">개인정보 처리 위탁 안내</Link>
        </div>
      </div>
      <div className="shell copyright">© 2026 PADO STORY. ALL RIGHTS RESERVED.</div>
    </footer>
  );
}
