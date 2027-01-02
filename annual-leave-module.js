/**
 * 3. 연차대장 & 직원 관리 모듈 컨트롤러 (Annual Leave Ledger & Employee Management v6.5)
 * [보안/프라이버시 강화] 약국장(전체 8인 대장 & 전체 통계) vs 일반직원(본인 발생/사용/잔여 연차 마이대시보드)
 */
window.AnnualLeaveModule = (function () {

  const _initCalDate = new Date();
  let currentCalYear = _initCalDate.getFullYear();
  let currentCalMonth = _initCalDate.getMonth() + 1;
  let calViewMode = 'grid'; // 'grid': 달력 뷰, 'list': 모바일 리스트 뷰
  let showInlineLeaveForm = false;

  function render(containerId) {
    const container = document.getElementById(containerId || 'module-content');
    if (!container) return;

    const currUser = window.SheetsSync.getCurrentUser();
    const isDirector = currUser && currUser.role === '약국장';

    const data = window.SheetsSync.getData();
    const employees = data.employees || [];
    const rawLeaveRequests = data.leaveRequests || [];

    // 🌴 연차대장 대상 필터링: 주 40시간 교대근무 월급제 '일반직원' 전용
    // - 근무약사: 「근무약사 표준 근로계약서(인트라넷 자율협의 변동형)」 제3조·제6조에 의거 가산형 시급제(기본시급+주휴20%+연차선지급6.58%) 적용으로 제외
    // - 약국장 및 예비인력: 모두 제외
    const isRegularStaff = (e) => {
      if (!e) return false;
      const role = String(e.role || '').trim();
      const pos = String(e.position || '').trim();
      const memo = String(e.memo || '').trim();
      if (
        role.includes('약국장') ||
        role.includes('약사') ||
        role.includes('예비') ||
        role.includes('일용') ||
        pos.includes('약사') ||
        pos.includes('일용') ||
        memo.includes('일용직') ||
        e.payType === 'HOURLY' ||
        e.payType === 'DIRECTOR' ||
        e.name === '문성도' ||
        e.name === '김배영' ||
        e.name === '이정은'
      ) {
        return false;
      }
      return role === '일반직원';
    };

    const targetEmployees = employees.filter(isRegularStaff);
    const targetEmpIds = new Set(targetEmployees.map(e => e.id));
    const targetEmpNames = new Set(targetEmployees.map(e => e.name));

    // 연차 신청 내역도 일반직원 대상 건만 필터링
    const leaveRequests = rawLeaveRequests.filter(r => {
      if (!r) return false;
      if (targetEmpIds.has(r.empId) || targetEmpNames.has(r.empName)) return true;
      const rRole = String(r.role || '').trim();
      if (rRole.includes('약국장') || rRole.includes('약사') || rRole.includes('예비')) return false;
      return rRole === '일반직원';
    });

    const isCurrUserRegularStaff = isRegularStaff(currUser);
    const canApplyLeave = isDirector || isCurrUserRegularStaff;

    // ⏱️ 직원별 기본 주 평균 소정근로시간 (법정 상한 40h 기준)
    const DEFAULT_WEEKLY_HOURS_MAP = {
      '이소연': 37.7,
      '김교환': 40,
      '김제희': 38.2,
      '김민정': 40
    };
    const getEmpWeeklyHours = (e) => {
      if (!e) return 40;
      if (e.weeklyHours !== undefined && e.weeklyHours !== null && !isNaN(Number(e.weeklyHours))) {
        return Math.min(40, Math.max(15, Number(e.weeklyHours)));
      }
      return DEFAULT_WEEKLY_HOURS_MAP[e.name] || 40;
    };

    // 약국장용 전체 대장 집계 (시간 단위 기준)
    const fmtHours = (h) => {
      const n = Math.round((Number(h) || 0) * 10) / 10;
      return Number.isInteger(n) ? `${n}시간` : `${n}시간`;
    };
    const fmtDaysEquiv = (h) => {
      const d = Math.round(((Number(h) || 0) / 8) * 10) / 10;
      return `${d}일`;
    };
    const totalGrantedHoursSum = Math.round(targetEmployees.reduce((sum, e) => {
      const calc = window.LaborCalculator.calculateStatutoryLeave(e.joinDate, getEmpWeeklyHours(e));
      return sum + (calc.totalGrantedHours !== undefined ? calc.totalGrantedHours : (calc.totalGranted * 8));
    }, 0) * 10) / 10;
    const totalUsedHoursSum = Math.round(targetEmployees.reduce((sum, e) => sum + ((e.usedLeave || 0) * 8), 0) * 10) / 10;
    const getLeaveMs = (r) => {
      if (r.createdAt) {
        if (typeof r.createdAt === 'number') return r.createdAt;
        const ms = new Date(String(r.createdAt).replace(/-/g, '/')).getTime();
        if (!isNaN(ms)) return ms;
      }
      if (r.id && typeof r.id === 'string' && r.id.startsWith('leave_')) {
        const num = parseInt(r.id.replace('leave_', ''), 10);
        if (!isNaN(num)) return num;
      }
      return 0;
    };

    const pendingRequests = leaveRequests.filter(r => r.status === 'PENDING').sort((a, b) => getLeaveMs(b) - getLeaveMs(a));
    const myLeaveRequests = (currUser ? leaveRequests.filter(r => r.empId === currUser.id) : []).sort((a, b) => getLeaveMs(b) - getLeaveMs(a));

    // 👤 일반 직원용 본인 연차 개인 집계 (약사/예비인력은 대상 아님)
    const myEmp = isCurrUserRegularStaff
      ? (targetEmployees.find(e => e.id === (currUser ? currUser.id : '')) || currUser)
      : (targetEmployees[0] || null);
    const myCalc = (isCurrUserRegularStaff && myEmp && myEmp.joinDate)
      ? window.LaborCalculator.calculateStatutoryLeave(myEmp.joinDate, getEmpWeeklyHours(myEmp))
      : { totalGranted: 0, totalGrantedHours: 0, weeklyHours: 40, tenureText: '해당없음 (시급제/예비)', description: '일반직원(월급제) 전용 연차대장' };
    const myGrantedHours = myCalc.totalGrantedHours !== undefined ? myCalc.totalGrantedHours : (myCalc.totalGranted * 8);
    const myUsedHours = Math.round(((isCurrUserRegularStaff && myEmp) ? ((myEmp.usedLeave || 0) * 8) : 0) * 10) / 10;
    const myRemainingHours = Math.max(0, Math.round((myGrantedHours - myUsedHours) * 10) / 10);
    const myPendingCount = myLeaveRequests.filter(r => r.status === 'PENDING').length;

    const todayStr = new Date().toISOString().split('T')[0];

    const html = `
      <div class="module-header d-flex justify-content-between align-items-center mb-4 flex-wrap gap-3">
        <div>
          <h2 style="font-size:24px; font-weight:800; color:#0f172a; margin-bottom:4px; letter-spacing:-0.5px;">
            ${isDirector ? '🌴 365메디스타약국 일반직원 연차대장 & 인사승인 Center' : (isCurrUserRegularStaff ? `🌴 ${currUser ? currUser.name : '직원'} 님의 연차 유급휴가 관리 센터` : '🌴 365메디스타약국 일반직원 전용 연차대장 안내')}
          </h2>
          <p class="subtitle" style="color:#64748b; font-size:14px; margin:0;">
            ${isDirector
              ? '일반직원 표준 근로계약서(주 40시간 월급제) 제7조·제9조 및 근로기준법 제60조 기준 <strong>일반직원 전용 연차 산정 대장</strong> (※ 시급제 약사·예비인력 제외)'
              : (isCurrUserRegularStaff
                ? '일반직원 표준 근로계약서 제7조·제9조에 따른 본인 법정 연차 실시간 조회 및 유급휴가(연차·반차·시간연차) 신청'
                : '근무약사(연차수당 선지급 가산형 시급제) 및 예비인력은 본 연차대장 명단에서 제외됩니다.')}
          </p>
        </div>
        ${canApplyLeave ? `
          <div class="header-actions">
            <button type="button" 
                    class="btn font-bold shadow-sm" 
                    onclick="AnnualLeaveModule.toggleInlineLeaveForm()" 
                    style="border-radius:14px; padding:11px 22px; font-size:15px; background:${showInlineLeaveForm ? '#334155' : 'linear-gradient(135deg, #059669 0%, #047857 100%)'}; color:#ffffff; border:none; box-shadow:0 4px 14px rgba(5,150,105,0.25); transition:all 0.2s;">
              <i class="fas ${showInlineLeaveForm ? 'fa-times' : 'fa-edit'} me-1.5"></i> 🌴 일반직원 연차신청서 (${showInlineLeaveForm ? '신청서 닫기 ▲' : '신청서 작성 ▼'})
            </button>
          </div>
        ` : ''}
      </div>

      ${(!isDirector && !isCurrUserRegularStaff) ? `
        <div class="card mb-4 shadow-sm text-center" style="border-radius:18px; border:1.5px solid #cbd5e1; background:#f8fafc; padding:24px;">
          <p style="font-size:14px; font-weight:700; color:#475569; margin:0;">
            🌴 연차대장 및 연차 달력은 <strong>일반직원 전용</strong> 메뉴입니다. (근무약사 및 예비인력 제외)
          </p>
        </div>
      ` : ''}

      <!-- 🌴 [단일 통합] 연차유급휴가 신청 인라인 폼 (팝업 중복 제거 및 럭셔리 반응형 핏) -->
      ${showInlineLeaveForm ? `
        <div id="inline-leave-box" class="card mb-4 shadow-sm" style="border-radius:22px; border:2px solid #059669; background:#ffffff; padding:24px 28px; box-shadow:0 10px 30px rgba(5,150,105,0.1);">
          <div class="d-flex justify-content-between align-items-center mb-4 border-bottom pb-3">
            <div class="d-flex align-items-center gap-3">
              <div style="width:42px; height:42px; border-radius:12px; background:#d1fae5; color:#059669; display:flex; align-items:center; justify-content:center; font-size:20px;">
                <i class="fas fa-umbrella-beach"></i>
              </div>
              <div>
                <h3 style="font-size:18px; font-weight:800; color:#065f46; margin:0;">
                  🌴 연차 유급휴가 신청서 작성
                </h3>
                <span style="font-size:12.5px; color:#64748b;">신청 제출 즉시 약국장 결재 대기 목록에 등록되며, 승인 시 연차가 자동 차감됩니다.</span>
              </div>
            </div>
            <button type="button" class="btn btn-sm btn-outline-secondary font-bold" onclick="AnnualLeaveModule.toggleInlineLeaveForm(false)" style="border-radius:10px; padding:6px 14px;">✕ 닫기</button>
          </div>

          <form onsubmit="AnnualLeaveModule.submitLeaveApplication(event)">
            <div class="row g-3 mb-3">
              <!-- 1. 신청 직원 (일반직원은 본인 고정, 약국장만 선택 가능) -->
              <div class="col-md-6">
                <label class="form-label font-bold" style="font-size:13.5px; color:#334155; margin-bottom:6px;">
                  <i class="fas fa-user text-emerald me-1"></i> 신청 직원
                </label>
                ${isDirector ? `
                  <select id="inline-leave-emp-id" class="form-select font-bold" required style="border-radius:12px; padding:12px 16px; border:1.5px solid #cbd5e1; background:#ffffff; font-size:14.5px; color:#0f172a;">
                    ${targetEmployees.map(e => `
                      <option value="${e.id}">${e.name} (${e.role} / ${e.position || '직원'})</option>
                    `).join('')}
                  </select>
                ` : `
                  <input type="hidden" id="inline-leave-emp-id" value="${currUser ? currUser.id : ''}">
                  <input type="text" class="form-control font-bold" value="${currUser ? currUser.name : '직원'} (${currUser ? currUser.role : '직무'} - 본인 신청)" readonly style="border-radius:12px; padding:12px 16px; border:1.5px solid #cbd5e1; background:#f8fafc; font-size:14.5px; color:#0f172a; cursor:not-allowed;">
                `}
              </div>

              <!-- 2. 시간 단위 차감 선택 (변동 교대근무 대응: 해당일 예정 실근로시간만큼 정확히 차감) -->
              <div class="col-md-6">
                <label class="form-label font-bold" style="font-size:13.5px; color:#334155; margin-bottom:6px;">
                  <i class="fas fa-stopwatch text-emerald me-1"></i> 차감 연차 시간 (시간 단위)
                  <span id="inline-leave-hours-equiv" style="font-size:11.5px; color:#059669; font-weight:700; margin-left:6px;">(= 1.0일 환산)</span>
                </label>
                <div class="d-flex gap-2 align-items-center">
                  <input type="number" id="inline-leave-hours" class="form-control font-bold" value="8" min="0.5" max="240" step="0.5" required oninput="AnnualLeaveModule.updateLeaveHoursHint()" style="border-radius:12px; padding:11px 14px; border:1.5px solid #cbd5e1; background:#ffffff; font-size:15px; color:#0f172a; max-width:130px; text-align:right; font-family:'Outfit',sans-serif;">
                  <span style="font-weight:800; color:#334155; font-size:14px;">시간</span>
                  <button type="button" class="btn btn-sm font-bold ms-auto" onclick="AnnualLeaveModule.autoFillScheduledHours()" style="background:#eff6ff; color:#1d4ed8; border:1.5px solid #93c5fd; border-radius:10px; padding:8px 12px; font-size:12px; white-space:nowrap;">
                    <i class="fas fa-magic me-1"></i> 해당일 스케줄 시간 불러오기
                  </button>
                </div>
                <div class="d-flex flex-wrap gap-1 mt-2">
                  ${[2, 4, 5, 6, 8, 9, 10, 12].map(h => `
                    <button type="button" onclick="AnnualLeaveModule.applyQuickLeaveHours(${h})" class="btn btn-xs font-bold" style="background:#f1f5f9; color:#334155; border:1px solid #cbd5e1; border-radius:8px; padding:3px 9px; font-size:11.5px;">
                      ${h}h${h === 4 ? ' 반차' : (h === 5 ? ' 토요' : (h === 8 ? ' 기본' : ''))}
                    </button>
                  `).join('')}
                </div>
                <input type="hidden" id="inline-leave-type" value="시간연차(8시간)">
              </div>
            </div>

            <div class="row g-3 mb-3">
              <!-- 3. 시작일자 -->
              <div class="col-md-6">
                <label class="form-label font-bold" style="font-size:13.5px; color:#334155; margin-bottom:6px;">
                  <i class="far fa-calendar-alt text-emerald me-1"></i> 휴가 시작일자
                </label>
                <input type="date" id="inline-leave-start" class="form-control font-bold" value="${todayStr}" required onchange="AnnualLeaveModule.autoFillScheduledHours(true)" style="border-radius:12px; padding:12px 16px; border:1.5px solid #cbd5e1; background:#ffffff; font-size:14.5px; color:#0f172a;">
              </div>

              <!-- 4. 종료일자 -->
              <div class="col-md-6">
                <label class="form-label font-bold" style="font-size:13.5px; color:#334155; margin-bottom:6px;">
                  <i class="far fa-calendar-check text-emerald me-1"></i> 휴가 종료일자
                </label>
                <input type="date" id="inline-leave-end" class="form-control font-bold" value="${todayStr}" required onchange="AnnualLeaveModule.autoFillScheduledHours(true)" style="border-radius:12px; padding:12px 16px; border:1.5px solid #cbd5e1; background:#ffffff; font-size:14.5px; color:#0f172a;">
              </div>
            </div>

            <div class="mb-3 p-2 px-3" style="background:#fffbeb; border:1px solid #fde68a; border-radius:10px; font-size:12px; color:#92400e; font-weight:600;">
              💡 <strong>시간 단위 연차 원칙</strong>: 그날 예정된 실근로시간(예: 12h / 8h / 6h / 토요일 5h)만큼 정확히 차감됩니다. 토요일(집중 근무일)은 원활한 약국 운영을 위해 사전 신청 및 동시 1명 우선 원칙으로 승인됩니다.
            </div>

            <!-- 5. 사유 -->
            <div class="mb-4">
              <label class="form-label font-bold" style="font-size:13.5px; color:#334155; margin-bottom:6px;">
                <i class="fas fa-comment-alt text-emerald me-1"></i> 연차 신청 사유
              </label>
              <textarea id="inline-leave-reason" class="form-control font-bold" rows="2" placeholder="연차 신청 사유를 입력하세요 (예: 여름 정기 휴가, 개인 사정, 병원 진료 등)..." required style="border-radius:12px; padding:12px 16px; border:1.5px solid #cbd5e1; background:#ffffff; font-size:14px; line-height:1.5; color:#0f172a;"></textarea>
            </div>

            <div class="d-flex justify-content-end gap-2">
              <button type="button" class="btn btn-secondary font-bold" onclick="AnnualLeaveModule.toggleInlineLeaveForm(false)" style="border-radius:12px; padding:10px 22px;">✕ 취소</button>
              <button type="submit" class="btn btn-success font-bold" style="border-radius:12px; padding:10px 28px; font-size:15px; background:#059669; box-shadow:0 4px 14px rgba(5,150,105,0.3);"><i class="fas fa-check me-1"></i> 🌴 연차 신청서 제출 완료</button>
            </div>
          </form>
        </div>
      ` : ''}

      <!-- 📊 KPI 요약 카드 (약국장: 전체 통계 / 직원: 본인 연차 통계) -->
      <div class="mb-4" style="display:grid; grid-template-columns:repeat(auto-fit,minmax(135px,1fr)); gap:10px;">
        ${isDirector ? `
          <!-- 👑 약국장 전용 KPI -->
          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #cbd5e1; background:#ffffff; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#475569;">연차 대상 (직원)</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#eff6ff;color:#2563eb;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-users"></i></div>
            </div>
            <div style="font-size:20px;font-weight:800;color:#0f172a;font-family:'Outfit',sans-serif;">${targetEmployees.length}<span style="font-size:12px;"> 명</span></div>
            <div style="font-size:10.5px;color:#64748b;">일반직원 전용 (약사·예비 제외)</div>
          </div>
          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #bfdbfe; background:#eff6ff; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#1e40af;">총 발생 연차 (시간)</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#dbeafe;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-calendar-check"></i></div>
            </div>
            <div style="font-size:20px;font-weight:800;color:#1d4ed8;font-family:'Outfit',sans-serif;">${totalGrantedHoursSum}<span style="font-size:12px;"> 시간</span></div>
            <div style="font-size:10.5px;color:#2563eb;">8h 환산 ${fmtDaysEquiv(totalGrantedHoursSum)} (전체 합계)</div>
          </div>
          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #fca5a5; background:#fff5f5; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#991b1b;">사용 연차 (시간)</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#fee2e2;color:#dc2626;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-umbrella-beach"></i></div>
            </div>
            <div style="font-size:20px;font-weight:800;color:#b91c1c;font-family:'Outfit',sans-serif;">${totalUsedHoursSum}<span style="font-size:12px;"> 시간</span></div>
            <div style="font-size:10.5px;color:#ef4444;">8h 환산 ${fmtDaysEquiv(totalUsedHoursSum)} (누적 사용)</div>
          </div>
          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #fde68a; background:#fffbeb; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#92400e;">결재 대기</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#fef3c7;color:#d97706;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-clock"></i></div>
            </div>
            <div style="font-size:20px;font-weight:800;color:#d97706;font-family:'Outfit',sans-serif;">${pendingRequests.length}<span style="font-size:12px;"> 건</span></div>
            <div style="font-size:10.5px;color:#b45309;">승인 대기 중</div>
          </div>
        ` : `
          <!-- 👤 일반 직원 본인 전용 KPI (시간 단위 발생, 사용, 잔여, 대기) -->
          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #bfdbfe; background:#eff6ff; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#1e40af;">🌴 내 발생 연차</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#dbeafe;color:#1d4ed8;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-calendar-check"></i></div>
            </div>
            <div style="font-size:22px;font-weight:800;color:#1d4ed8;font-family:'Outfit',sans-serif;">${myGrantedHours}<span style="font-size:12px;"> 시간</span></div>
            <div style="font-size:10.5px;color:#2563eb;">주 ${myCalc.weeklyHours || 40}h · ${fmtDaysEquiv(myGrantedHours)} 환산</div>
          </div>

          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #fca5a5; background:#fff5f5; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#991b1b;">🏖️ 내 사용 연차</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#fee2e2;color:#dc2626;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-umbrella-beach"></i></div>
            </div>
            <div style="font-size:22px;font-weight:800;color:#b91c1c;font-family:'Outfit',sans-serif;">${myUsedHours}<span style="font-size:12px;"> 시간</span></div>
            <div style="font-size:10.5px;color:#ef4444;">8h 환산 ${fmtDaysEquiv(myUsedHours)} 사용</div>
          </div>

          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #bbf7d0; background:#f0fdf4; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#15803d;">✨ 내 잔여 연차</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#dcfce7;color:#16a34a;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-star"></i></div>
            </div>
            <div style="font-size:22px;font-weight:800;color:#15803d;font-family:'Outfit',sans-serif;">${myRemainingHours}<span style="font-size:12px;"> 시간</span></div>
            <div style="font-size:10.5px;color:#059669;">${myRemainingHours > 0 ? `${fmtDaysEquiv(myRemainingHours)} 환산 사용가능` : '잔여 없음'}</div>
          </div>

          <div class="kpi-summary-card p-3" style="border-radius:16px; border:1.5px solid #fde68a; background:#fffbeb; display:flex; flex-direction:column; justify-content:space-between;">
            <div class="d-flex justify-content-between align-items-center mb-1">
              <span style="font-size:12px; font-weight:800; color:#92400e;">⏳ 내 결재 대기</span>
              <div style="width:24px;height:24px;border-radius:6px;background:#fef3c7;color:#d97706;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fas fa-clock"></i></div>
            </div>
            <div style="font-size:22px;font-weight:800;color:#d97706;font-family:'Outfit',sans-serif;">${myPendingCount}<span style="font-size:12px;"> 건</span></div>
            <div style="font-size:10.5px;color:#b45309;">약국장 승인 대기</div>
          </div>
        `}
      </div>

      <!-- 👑 약국장 접속 시: 결재 대기 연차 목록 원스톱 승인/반려 섹션 -->
      ${isDirector ? `
        <div class="card mb-5 shadow-sm" style="border-radius:20px; border:2px solid #f59e0b; background:#fffdf5; overflow:hidden; box-shadow:0 8px 24px rgba(245,158,11,0.12);">
          <div class="card-header d-flex justify-content-between align-items-center flex-wrap gap-2" style="background:linear-gradient(135deg, #78350f 0%, #b45309 100%); color:#ffffff; padding:16px 22px;">
            <div class="d-flex align-items-center gap-2">
              <div style="width:36px; height:36px; border-radius:10px; background:rgba(255,255,255,0.2); display:flex; align-items:center; justify-content:center; font-size:18px;">
                <i class="fas fa-user-shield text-warning"></i>
              </div>
              <div>
                <h3 style="font-size:17px; font-weight:800; margin:0; color:#ffffff;">
                  👑 약국장 전용: 결재 대기 연차 신청 목록 (${pendingRequests.length}건)
                </h3>
              </div>
            </div>
            
            ${pendingRequests.length > 0 ? `
              <div class="d-flex align-items-center gap-2 flex-wrap ms-auto">
                <label class="text-white font-bold d-flex align-items-center gap-1" style="font-size:13px; cursor:pointer;">
                  <input type="checkbox" id="leave-select-all-pending" onchange="AnnualLeaveModule.toggleSelectAll(this)" style="width:16px; height:16px;">
                  <span>전체 선택 (<span id="leave-selected-count">0</span>건)</span>
                </label>
                <button type="button" class="btn btn-sm btn-success font-bold" onclick="AnnualLeaveModule.bulkApprove()" style="border-radius:8px; padding:6px 14px; font-size:13px; box-shadow:0 2px 8px rgba(16,185,129,0.3);">
                  <i class="fas fa-check-double me-1"></i> 선택 일괄 승인
                </button>
                <button type="button" class="btn btn-sm btn-danger font-bold" onclick="AnnualLeaveModule.bulkDelete()" style="border-radius:8px; padding:6px 14px; font-size:13px;">
                  <i class="fas fa-trash-alt me-1"></i> 선택 반려/삭제
                </button>
              </div>
            ` : ''}
          </div>

          <div class="card-body p-0">
            ${pendingRequests.length === 0 ? `
              <div class="p-4 text-center text-muted" style="font-size:14px; background:#ffffff;">
                <i class="fas fa-check-circle text-success mb-2" style="font-size:28px;"></i><br>
                <strong style="color:#0f172a;">현재 결재 대기 중인 직원의 연차 신청 건이 없습니다.</strong><br>
                <span style="font-size:12.5px; color:#64748b;">모든 신청이 승인 완료되어 정상 근무 및 휴가 스케줄에 반영되었습니다.</span>
              </div>
            ` : `
              <div class="table-responsive">
                <table class="table table-hover align-middle mb-0" style="font-size:13.5px; min-width:760px;">
                  <thead style="background:#f8fafc; color:#475569; font-weight:700; border-bottom:1.5px solid #e2e8f0;">
                    <tr>
                      <th style="width:50px; text-align:center;">선택</th>
                      <th style="width:140px;">신청 직원</th>
                      <th style="width:100px; text-align:center;">구분</th>
                      <th style="width:180px; text-align:center;">신청 기간</th>
                      <th style="width:90px; text-align:center;">차감 일수</th>
                      <th>신청 사유</th>
                      <th style="width:130px; text-align:center;">신청 일시</th>
                      <th style="width:140px; text-align:center;">원터치 결재</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${pendingRequests.map(req => `
                      <tr style="background:#ffffff; border-bottom:1px solid #f1f5f9;">
                        <td style="text-align:center;">
                          <input type="checkbox" class="leave-pending-chk" value="${req.id}" onchange="AnnualLeaveModule.updateSelectedCount()" style="width:16px; height:16px;">
                        </td>
                        <td>
                          <strong style="font-size:15px; color:#0f172a;">${req.empName}</strong>
                          <span class="badge ${req.role.includes('약사') ? 'bg-primary' : 'bg-secondary'} ms-1" style="font-size:11px; padding:3px 6px; border-radius:6px;">${req.role}</span>
                        </td>
                        <td style="text-align:center;">
                          <span class="badge" style="background:#dbeafe; color:#1e40af; border:1px solid #bfdbfe; font-size:12px; padding:4px 8px; border-radius:6px; font-weight:700;">${req.type}</span>
                        </td>
                        <td style="text-align:center; font-family:'Outfit',sans-serif; font-weight:700; color:#1e293b;">
                          ${req.startDate} ~ ${req.endDate}
                        </td>
                        <td style="text-align:center;">
                          <strong style="color:#059669; font-size:15px; font-family:'Outfit',sans-serif;">${req.daysCount}일</strong>
                        </td>
                        <td style="color:#334155; font-weight:500;">
                          ${req.reason}
                        </td>
                        <td style="text-align:center; font-size:12px; color:#64748b; font-family:'Outfit',sans-serif;">
                          ${req.createdAt || '-'}
                        </td>
                        <td style="text-align:center;">
                          <div class="d-flex align-items-center justify-content-center gap-1">
                            <button type="button" class="btn btn-sm btn-success font-bold" onclick="AnnualLeaveModule.approveLeaveRequest('${req.id}')" style="border-radius:8px; padding:5px 10px; font-size:12px; box-shadow:0 2px 6px rgba(16,185,129,0.3);">
                              <i class="fas fa-check"></i> 승인
                            </button>
                            <button type="button" class="btn btn-sm btn-danger font-bold" onclick="AnnualLeaveModule.rejectLeaveRequest('${req.id}')" style="border-radius:8px; padding:5px 10px; font-size:12px;">
                              <i class="fas fa-times"></i> 반려
                            </button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        </div>
      ` : `
        <!-- 👤 직원 접속 시: 본인 연차 신청 및 결재 진행 현황 카드 -->
        <div class="card mb-5 shadow-sm" style="border-radius:18px; border:1.5px solid #cbd5e1; background:#ffffff; overflow:hidden;">
          <div class="card-header d-flex justify-content-between align-items-center" style="background:#f8fafc; padding:14px 20px; border-bottom:1.5px solid #e2e8f0;">
            <h4 style="font-size:15px; font-weight:800; color:#0f172a; margin:0;">
              <i class="fas fa-user-clock text-primary me-2"></i> ${currUser ? currUser.name : '본인'} 님의 연차 유급휴가 신청 및 처리 내역
            </h4>
          </div>
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0" style="font-size:13.5px;">
              <thead style="background:#ffffff; color:#64748b; font-weight:700; border-bottom:1px solid #e2e8f0;">
                <tr>
                  <th style="padding:12px 16px;">신청 구분</th>
                  <th style="padding:12px 16px; text-align:center;">신청 기간</th>
                  <th style="padding:12px 16px; text-align:center;">차감 일수</th>
                  <th style="padding:12px 16px;">신청 사유</th>
                  <th style="padding:12px 16px; text-align:center;">결재 상태</th>
                  <th style="padding:12px 16px; text-align:center;">신청 일시</th>
                </tr>
              </thead>
              <tbody>
                ${myLeaveRequests.length === 0 ? `
                  <tr>
                    <td colspan="6" class="text-center py-4 text-muted" style="font-size:13.5px;">
                      <i class="fas fa-info-circle me-1"></i>아직 신청하신 연차 유급휴가 내역이 없습니다. 상단 <strong>[🌴 연차유급휴가 신청서 작성]</strong> 버튼을 눌러 신청해 보세요!
                    </td>
                  </tr>
                ` : myLeaveRequests.map(r => `
                  <tr>
                    <td style="padding:12px 16px;"><strong>${r.type}</strong></td>
                    <td style="padding:12px 16px; text-align:center; font-family:'Outfit',sans-serif; font-weight:700;">${r.startDate} ~ ${r.endDate}</td>
                    <td style="padding:12px 16px; text-align:center; font-weight:700; color:#059669; font-family:'Outfit',sans-serif;">${r.hoursCount !== undefined ? `${r.hoursCount}시간` : `${Math.round((Number(r.daysCount)||0)*8*10)/10}시간`} <small class="text-muted">(${r.daysCount}일)</small></td>
                    <td style="padding:12px 16px; color:#334155;">${r.reason}</td>
                    <td style="padding:12px 16px; text-align:center;">
                      ${r.status === 'APPROVED' ? '<span class="badge bg-success" style="padding:5px 10px; border-radius:12px;"><i class="fas fa-check me-1"></i>승인 완료</span>' : (r.status === 'REJECTED' ? '<span class="badge bg-danger" style="padding:5px 10px; border-radius:12px;"><i class="fas fa-times me-1"></i>반려됨</span>' : '<span class="badge bg-warning text-dark" style="padding:5px 10px; border-radius:12px;"><i class="fas fa-clock me-1"></i>약국장 결재 대기</span>')}
                    </td>
                    <td style="padding:12px 16px; text-align:center; font-size:12px; color:#64748b; font-family:'Outfit',sans-serif;">
                      ${r.createdAt || '-'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}

      <!-- 👑 약국장에게만 통계 및 전체 산정 대장 노출 -->
      ${isDirector ? `
        <!-- 1. 365메디스타약국 일반직원 연차 유급휴가 산정 대장 -->
        <div class="card-section mb-6" style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:20px; padding:24px; box-shadow:0 4px 18px rgba(15,23,42,0.03);">
          <div class="section-title-bar mb-4 pb-3 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
              <h3 style="font-size:18px; font-weight:800; color:#0f172a; margin:0;"><i class="fas fa-list-alt text-primary me-2"></i>365메디스타약국 일반직원 시간단위 연차 산정 대장 (약사·예비·일용 제외)</h3>
              <span class="text-muted" style="font-size:13px;">⏱️ 주 평균 소정근로시간 비례 시간 단위 산정 (예정 근무시간만큼 정확히 차감 · 8시간 = 1일 환산)</span>
            </div>
          </div>
          <div class="table-responsive" style="border-radius:12px; overflow-x:auto; border:1px solid #e2e8f0;">
            <table class="data-table align-middle mb-0" style="font-size:13.5px; min-width:860px;">
              <thead>
                <tr style="background:#f8fafc; font-weight:700; color:#334155;">
                  <th style="padding:12px 14px;">성명</th>
                  <th style="padding:12px 12px;">상세 직책</th>
                  <th style="padding:12px 12px; text-align:center;">입사 일자</th>
                  <th style="padding:12px 12px; text-align:center;">근속 연수</th>
                  <th style="width: 115px; text-align: center; padding:12px 10px;">주 평균 시간</th>
                  <th style="width: 120px; text-align: center; padding:12px 12px;">총 발생 연차</th>
                  <th style="width: 110px; text-align: center; padding:12px 12px;">사용 연차</th>
                  <th style="width: 120px; text-align: center; padding:12px 12px;">잔여 연차</th>
                  <th style="padding:12px 14px;">비고 및 산정 기준</th>
                </tr>
              </thead>
              <tbody>
                ${targetEmployees.map(emp => {
                  const wkHours = getEmpWeeklyHours(emp);
                  const calc = window.LaborCalculator.calculateStatutoryLeave(emp.joinDate, wkHours);
                  const grantedH = calc.totalGrantedHours !== undefined ? calc.totalGrantedHours : (calc.totalGranted * 8);
                  const usedH = Math.round(((emp.usedLeave || 0) * 8) * 10) / 10;
                  const remainingH = Math.round((grantedH - usedH) * 10) / 10;

                  return `
                    <tr style="border-bottom:1px solid #f1f5f9;">
                      <td style="padding:12px 14px;"><strong>${emp.name}</strong></td>
                      <td style="padding:12px 12px;"><span class="badge badge-staff">${emp.position || '직원'}</span></td>
                      <td style="padding:12px 12px; text-align:center; font-family:'Outfit',sans-serif;">${emp.joinDate}</td>
                      <td style="padding:12px 12px; text-align:center;"><strong>${calc.tenureText}</strong></td>
                      <td style="padding:10px 8px; text-align:center;">
                        <div class="d-inline-flex align-items-center gap-1">
                          <input type="number" step="0.1" min="15" max="40" value="${wkHours}" onchange="AnnualLeaveModule.updateWeeklyHours('${emp.id}', this.value)" style="width:66px; text-align:right; border:1.5px solid #cbd5e1; border-radius:8px; padding:4px 6px; font-weight:800; font-size:13px; color:#0f172a; font-family:'Outfit',sans-serif;" title="직원별 주 평균 소정근로시간 (15~40시간)">
                          <span style="font-size:12px; font-weight:700; color:#64748b;">h</span>
                        </div>
                      </td>
                      <td class="text-center font-bold text-primary" style="padding:12px 12px; font-family:'Outfit',sans-serif;">
                        <div>${grantedH}시간</div>
                        <small class="text-muted" style="font-size:11px;">(${fmtDaysEquiv(grantedH)})</small>
                      </td>
                      <td class="text-center font-bold text-muted" style="padding:12px 12px; font-family:'Outfit',sans-serif;">
                        <div>${usedH}시간</div>
                        <small style="font-size:11px;">(${fmtDaysEquiv(usedH)})</small>
                      </td>
                      <td class="text-center font-bold ${remainingH > 0 ? 'text-success' : 'text-danger'}" style="padding:12px 12px; font-size:15.5px; font-family:'Outfit',sans-serif;">
                        <div>${remainingH}시간</div>
                        <small class="text-muted" style="font-size:11px; font-weight:600;">(${fmtDaysEquiv(remainingH)})</small>
                      </td>
                      <td style="padding:12px 14px;"><small class="text-muted">${calc.description}</small></td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : `
        <!-- 👤 일반 직원 전용: 본인 법정 연차 상세 산정 카드 (시간 단위) -->
        <div class="card-section mb-6" style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:20px; padding:24px; box-shadow:0 4px 18px rgba(15,23,42,0.03);">
          <div class="section-title-bar mb-4 pb-3 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
              <h3 style="font-size:18px; font-weight:800; color:#0f172a; margin:0;"><i class="fas fa-id-card text-primary me-2"></i>${currUser ? currUser.name : '본인'} 님의 시간단위 연차 상세 산정 내역</h3>
              <span class="text-muted" style="font-size:13px;">⏱️ 주 평균 ${myCalc.weeklyHours || 40}시간 기준 · 실제 예정 근무시간만큼 정확히 차감됩니다.</span>
            </div>
          </div>
          <div class="table-responsive" style="border-radius:12px; border:1px solid #e2e8f0;">
            <table class="table align-middle mb-0" style="font-size:14px;">
              <thead style="background:#f8fafc; font-weight:700; color:#334155;">
                <tr>
                  <th style="padding:12px 16px;">성명</th>
                  <th style="padding:12px 14px;">직무/직책</th>
                  <th style="padding:12px 14px; text-align:center;">입사 일자</th>
                  <th style="padding:12px 14px; text-align:center;">근속 연수</th>
                  <th style="width: 120px; text-align: center; padding:12px 14px;">발생 연차</th>
                  <th style="width: 110px; text-align: center; padding:12px 14px;">사용 연차</th>
                  <th style="width: 120px; text-align: center; padding:12px 14px;">잔여 연차</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style="padding:14px 16px;"><strong>${myEmp ? myEmp.name : (currUser ? currUser.name : '')}</strong></td>
                  <td style="padding:14px 14px;"><span class="badge ${(myEmp && myEmp.role.includes('약사')) ? 'badge-pharmacist' : 'badge-staff'}">${myEmp ? myEmp.role : ''} (${myEmp ? (myEmp.position || '직원') : ''})</span></td>
                  <td style="padding:14px 14px; text-align:center; font-family:'Outfit',sans-serif;">${myEmp ? myEmp.joinDate : '-'}</td>
                  <td style="padding:14px 14px; text-align:center;"><strong>${myCalc.tenureText}</strong></td>
                  <td class="text-center font-bold text-primary" style="padding:14px 14px; font-size:15.5px; font-family:'Outfit',sans-serif;">${myGrantedHours}시간 <small class="text-muted">(${fmtDaysEquiv(myGrantedHours)})</small></td>
                  <td class="text-center font-bold text-muted" style="padding:14px 14px; font-size:15.5px; font-family:'Outfit',sans-serif;">${myUsedHours}시간</td>
                  <td class="text-center font-bold ${myRemainingHours > 0 ? 'text-success' : 'text-danger'}" style="padding:14px 14px; font-size:17px; font-family:'Outfit',sans-serif;">
                    ${myRemainingHours}시간 <small class="text-muted" style="font-size:11.5px;">(${fmtDaysEquiv(myRemainingHours)})</small>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      `}

      <!-- 2. 📅 월간 연차신청 달력 현황 (7열 독립 반응형 그리드 탑재) -->
      <div class="card-section schedule-calendar-card mb-5" style="background:#ffffff; border:1.5px solid #cbd5e1; border-radius:20px; padding:24px; box-shadow:0 4px 18px rgba(15,23,42,0.03);">
        <div class="section-title-bar flex-between flex-wrap gap-2 mb-4 pb-3 border-bottom">
          <div>
            <h3 style="font-size:18px; font-weight:800; color:#0f172a; margin:0;"><i class="far fa-calendar-alt text-warning me-2"></i>월간 연차신청 달력 현황 (${currentCalYear}년 ${currentCalMonth}월)</h3>
            <span class="text-muted" style="font-size:13px;">📅 승인 확정 연차 및 결재 대기 중인 일반직원 전용 휴가 일정 (근무약사 제외)</span>
          </div>

          <div class="d-flex align-items-center gap-3 flex-wrap">
            <!-- 1. 토글 스위치 (달력/목록) -->
            <div style="background:#f1f5f9; padding:4px; border-radius:12px; display:inline-flex; border:1px solid #e2e8f0;">
              <button type="button" onclick="AnnualLeaveModule.setCalViewMode('grid')" style="border:none; background:${calViewMode === 'grid' ? '#ffffff' : 'transparent'}; color:${calViewMode === 'grid' ? '#0f172a' : '#64748b'}; box-shadow:${calViewMode === 'grid' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none'}; border-radius:8px; padding:6px 16px; font-size:13px; font-weight:800; transition:all 0.2s;">
                <i class="fas fa-th me-1"></i> 달력
              </button>
              <button type="button" onclick="AnnualLeaveModule.setCalViewMode('list')" style="border:none; background:${calViewMode === 'list' ? '#ffffff' : 'transparent'}; color:${calViewMode === 'list' ? '#0f172a' : '#64748b'}; box-shadow:${calViewMode === 'list' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none'}; border-radius:8px; padding:6px 16px; font-size:13px; font-weight:800; transition:all 0.2s;">
                <i class="fas fa-list me-1"></i> 목록
              </button>
            </div>

            <!-- 2. 일체형 월 네비게이션 -->
            <div style="display:inline-flex; align-items:center; background:#ffffff; border:1.5px solid #cbd5e1; border-radius:12px; overflow:hidden; box-shadow:0 2px 8px rgba(0,0,0,0.03);">
              <button type="button" onclick="AnnualLeaveModule.changeCalMonth(-1)" style="border:none; background:transparent; color:#475569; padding:8px 16px; cursor:pointer; transition:background 0.2s;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='transparent'">
                <i class="fas fa-chevron-left"></i>
              </button>
              <span style="font-size:15px; font-weight:800; color:#0f172a; padding:0 12px; min-width:100px; text-align:center; font-family:'Outfit', sans-serif;">
                ${currentCalYear}년 ${currentCalMonth}월
              </span>
              <button type="button" onclick="AnnualLeaveModule.changeCalMonth(1)" style="border:none; background:transparent; color:#475569; padding:8px 16px; cursor:pointer; transition:background 0.2s;" onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='transparent'">
                <i class="fas fa-chevron-right"></i>
              </button>
            </div>
          </div>
        </div>

        <div id="annual-leave-calendar-container" class="mt-4">
          ${calViewMode === 'grid' ? renderCalendarGrid(leaveRequests) : renderCalendarList(leaveRequests)}
        </div>
      </div>
    `;

    container.innerHTML = html;
  }

  // 👑 약국장 연차 단건 승인 함수
  function approveLeaveRequest(reqId) {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser || currUser.role !== '약국장') {
      alert('🔒 [보안 권한 통제] 연차 결재 승인은 약국장 계정으로만 가능합니다.');
      return;
    }

    const data = window.SheetsSync.getData();
    const leaveRequests = data.leaveRequests || [];
    const req = leaveRequests.find(r => r.id === reqId);
    if (!req) return;

    if (!confirm(`'${req.empName}' 님의 ${req.type} (${req.daysCount}일: ${req.startDate} ~ ${req.endDate}) 신청을 최종 승인하시겠습니까?`)) {
      return;
    }

    req.status = 'APPROVED';
    req.approvedAt = new Date().toLocaleString('ko-KR');
    req.updatedAt = Date.now();

    const employees = data.employees || [];
    const emp = employees.find(e => e.id === req.empId);
    if (emp) {
      emp.usedLeave = (emp.usedLeave || 0) + req.daysCount;
      emp.updatedAt = Date.now();
      window.SheetsSync.saveEmployees(employees);
    }

    window.SheetsSync.saveLeaveRequests(leaveRequests);
    if (typeof window.SheetsSync.pushToCloud === 'function') {
      window.SheetsSync.pushToCloud();
    }
    render('module-content');
    alert(`🎉 '${req.empName}' 님의 ${req.type} 신청이 성공적으로 승인 완료되었습니다!\n(직원 연차 대장에 자동 차감 반영되었습니다)`);
  }

  // 👑 약국장 연차 단건 반려 함수
  function rejectLeaveRequest(reqId) {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser || currUser.role !== '약국장') {
      alert('🔒 [보안 권한 통제] 연차 반려 처리는 약국장 계정으로만 가능합니다.');
      return;
    }

    const data = window.SheetsSync.getData();
    const leaveRequests = data.leaveRequests || [];
    const req = leaveRequests.find(r => r.id === reqId);
    if (!req) return;

    const reason = prompt(`'${req.empName}' 님의 연차 신청을 반려하시겠습니까?\n직원에게 전달할 반려 사유를 입력해 주세요:`, '약국 운영 일정상 해당일자 인원 부족');
    if (reason === null) return;

    req.status = 'REJECTED';
    req.rejectReason = reason;
    req.approvedAt = new Date().toLocaleString('ko-KR');
    req.updatedAt = Date.now();

    window.SheetsSync.saveLeaveRequests(leaveRequests);
    if (typeof window.SheetsSync.pushToCloud === 'function') {
      window.SheetsSync.pushToCloud();
    }
    render('module-content');
    alert(`'${req.empName}' 님의 연차 신청이 반려 처리되었습니다.`);
  }

  // 👑 약국장 연차 선택 일괄 승인
  function bulkApprove() {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser || currUser.role !== '약국장') {
      alert('🔒 [보안 권한 통제] 약국장 계정으로만 가능합니다.');
      return;
    }

    const chks = document.querySelectorAll('.leave-pending-chk:checked');
    if (chks.length === 0) {
      alert('일괄 승인할 연차 신청 항목을 체크박스로 선택해 주세요.');
      return;
    }

    if (!confirm(`선택하신 ${chks.length}건의 연차 신청을 일괄 최종 승인하시겠습니까?`)) {
      return;
    }

    const data = window.SheetsSync.getData();
    const leaveRequests = data.leaveRequests || [];
    const employees = data.employees || [];
    const idsToApprove = Array.from(chks).map(c => c.value);

    idsToApprove.forEach(id => {
      const req = leaveRequests.find(r => r.id === id);
      if (req && req.status === 'PENDING') {
        req.status = 'APPROVED';
        req.approvedAt = new Date().toLocaleString('ko-KR');
        req.updatedAt = Date.now();
        const emp = employees.find(e => e.id === req.empId);
        if (emp) {
          emp.usedLeave = (emp.usedLeave || 0) + req.daysCount;
          emp.updatedAt = Date.now();
        }
      }
    });

    window.SheetsSync.saveEmployees(employees);
    window.SheetsSync.saveLeaveRequests(leaveRequests);
    if (typeof window.SheetsSync.pushToCloud === 'function') {
      window.SheetsSync.pushToCloud();
    }
    render('module-content');
    alert(`🎉 선택하신 ${chks.length}건의 연차가 한 번에 일괄 승인 완료되었습니다!`);
  }

  // 👑 약국장 연차 선택 일괄 삭제/반려
  function bulkDelete() {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser || currUser.role !== '약국장') {
      alert('🔒 [보안 권한 통제] 약국장 계정으로만 가능합니다.');
      return;
    }

    const chks = document.querySelectorAll('.leave-pending-chk:checked');
    if (chks.length === 0) {
      alert('일괄 삭제/반려할 연차 신청 항목을 체크박스로 선택해 주세요.');
      return;
    }

    if (!confirm(`선택하신 ${chks.length}건의 연차 신청 내역을 삭제/반려하시겠습니까?`)) {
      return;
    }

    const data = window.SheetsSync.getData();
    let leaveRequests = data.leaveRequests || [];
    const idsToDelete = Array.from(chks).map(c => c.value);

    idsToDelete.forEach(id => {
      if (typeof window.SheetsSync.addDeletedId === 'function') {
        window.SheetsSync.addDeletedId(id);
      }
    });

    leaveRequests = leaveRequests.filter(r => !idsToDelete.includes(r.id));
    window.SheetsSync.saveLeaveRequests(leaveRequests);
    if (typeof window.SheetsSync.pushToCloud === 'function') {
      window.SheetsSync.pushToCloud();
    }
    render('module-content');
    alert(`선택하신 ${idsToDelete.length}건의 연차 신청 항목이 삭제/반려되었습니다.`);
  }

  function updateSelectedCount() {
    const chks = document.querySelectorAll('.leave-pending-chk:checked');
    const el = document.getElementById('leave-selected-count');
    if (el) el.textContent = chks.length;
  }

  function toggleSelectAll(masterChk) {
    const chks = document.querySelectorAll('.leave-pending-chk');
    chks.forEach(c => c.checked = masterChk.checked);
    updateSelectedCount();
  }

  function toggleInlineLeaveForm(forceState) {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser) {
      alert('⚠️ 연차 신청을 위해 먼저 로그인해 주세요.');
      if (window.App && typeof window.App.showLoginModal === 'function') {
        window.App.showLoginModal();
      }
      return;
    }

    if (forceState !== undefined) {
      showInlineLeaveForm = forceState;
    } else {
      showInlineLeaveForm = !showInlineLeaveForm;
    }
    render('module-content');
    if (showInlineLeaveForm) {
      setTimeout(() => {
        const box = document.getElementById('inline-leave-box');
        if (box && typeof box.scrollIntoView === 'function') {
          box.scrollIntoView({ behavior: 'smooth' });
        }
      }, 50);
    }
  }

  function submitLeaveApplication(e) {
    if (e) e.preventDefault();

    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser) {
      alert('⚠️ 연차 신청을 위해 먼저 로그인해 주세요.');
      if (window.App && typeof window.App.showLoginModal === 'function') {
        window.App.showLoginModal();
      }
      return;
    }

    const empIdInput = document.getElementById('inline-leave-emp-id');
    const empId = empIdInput ? empIdInput.value.trim() : '';
    const type = (document.getElementById('inline-leave-type') || {}).value || '연차';
    const startDate = (document.getElementById('inline-leave-start') || {}).value || '';
    const endDate = (document.getElementById('inline-leave-end') || {}).value || '';
    const reason = (document.getElementById('inline-leave-reason') || {}).value || '';

    if (!startDate || !endDate || !reason.trim()) {
      alert('⚠️ 시작일자, 종료일자, 신청 사유는 필수 입력 사항입니다.');
      return;
    }

    const emps = window.SheetsSync.getEmployees() || [];
    const target = emps.find(emp => emp.id === empId) || window.SheetsSync.getCurrentUser();

    if (target && (String(target.role || '').includes('약사') || String(target.role || '').includes('예비') || target.payType === 'HOURLY')) {
      alert('⚠️ 본 연차대장은 주 40시간 월급제 일반직원 전용입니다.\n(시급제 근무약사 및 예비인력은 연차대장 신청 대상에서 제외됩니다.)');
      return;
    }

    const hoursInput = document.getElementById('inline-leave-hours');
    const hoursCount = hoursInput ? (Math.round((parseFloat(hoursInput.value) || 0) * 10) / 10) : 8;
    if (hoursCount <= 0) {
      alert('⚠️ 차감할 연차 시간을 0.5시간 이상 입력해 주세요.');
      return;
    }
    const daysCount = Math.round((hoursCount / 8) * 1000) / 1000;
    const finalType = `연차 (${hoursCount}시간)`;

    const data = window.SheetsSync.getData();
    const leaveRequests = data.leaveRequests || [];

    const newReq = {
      id: 'l_' + Date.now(),
      empId: target ? target.id : 'emp_unknown',
      empName: target ? target.name : '직원',
      role: target ? target.role : '일반직원',
      startDate: startDate,
      endDate: endDate,
      hoursCount: hoursCount,
      daysCount: daysCount,
      type: finalType,
      reason: reason.trim(),
      status: 'PENDING',
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    leaveRequests.push(newReq);
    window.SheetsSync.saveLeaveRequests(leaveRequests);

    showInlineLeaveForm = false;

    alert(`🎉 [${target ? target.name : '직원'}] 님의 유급휴가 신청서(${startDate} ~ ${endDate}, 총 ${hoursCount}시간 / ${Math.round((hoursCount / 8) * 10) / 10}일 환산)가 정상 제출되었습니다!\n(약국장 승인 후 연차 대장에 자동 차감 반영됩니다)`);
    
    render('module-content');
  }

  // 📅 완벽한 7열 반응형 연차 달력 그리드 (PC & 스마트폰 깨짐 방지)
  function renderCalendarGrid(leaveRequests) {
    const year = currentCalYear;
    const month = currentCalMonth;
    const firstDay = new Date(year, month - 1, 1);
    const lastDay = new Date(year, month, 0);

    const startDayOfWeek = firstDay.getDay();
    const totalDays = lastDay.getDate();
    const todayStr = new Date().toISOString().split('T')[0];

    let html = `
      <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:14px; padding:12px 16px; margin-bottom:16px;" class="d-flex justify-content-between align-items-center flex-wrap gap-2">
        <div class="d-flex align-items-center gap-3 flex-wrap" style="font-size:12.5px; font-weight:700;">
          <span style="color:#065f46; background:#d1fae5; border:1px solid #6ee7b7; padding:4px 10px; border-radius:12px; display:inline-flex; align-items:center; gap:4px;">
            <i class="fas fa-check-circle"></i> 🌴 승인 확정 연차
          </span>
          <span style="color:#92400e; background:#fef3c7; border:1px solid #fde68a; padding:4px 10px; border-radius:12px; display:inline-flex; align-items:center; gap:4px;">
            <i class="fas fa-clock"></i> ⏳ 결재 대기 중
          </span>
        </div>
        <span class="text-muted" style="font-size:12.5px; font-weight:600;"><i class="fas fa-info-circle me-1"></i>승인된 연차는 자동으로 직원 휴가 스케줄에 연동됩니다.</span>
      </div>

      <div style="overflow-x:auto; -webkit-overflow-scrolling:touch; border-radius:16px; border:1.5px solid #cbd5e1; background:#cbd5e1;">
        <div style="display:grid; grid-template-columns:repeat(7, minmax(100px, 1fr)); gap:1px; width:100%; min-width:700px; background:#cbd5e1;">
          
          <!-- 요일 헤더 -->
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#dc2626; border-bottom:2px solid #cbd5e1;">일</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#334155; border-bottom:2px solid #cbd5e1;">월</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#334155; border-bottom:2px solid #cbd5e1;">화</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#334155; border-bottom:2px solid #cbd5e1;">수</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#334155; border-bottom:2px solid #cbd5e1;">목</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#334155; border-bottom:2px solid #cbd5e1;">금</div>
          <div style="background:#ffffff; padding:12px 4px; text-align:center; font-weight:800; font-size:14px; color:#2563eb; border-bottom:2px solid #cbd5e1;">토</div>
    `;

    // 1일 전 빈 셀 채우기
    for (let i = 0; i < startDayOfWeek; i++) {
      html += `<div style="background:#f8fafc; min-height:115px;"></div>`;
    }

    // 날짜 셀 채우기
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayOfWeek = (startDayOfWeek + day - 1) % 7;
      const isToday = dateStr === todayStr;

      const dayLeaves = leaveRequests.filter(l => {
        return dateStr >= l.startDate && dateStr <= l.endDate;
      });

      html += `
        <div style="background:#ffffff; min-height:115px; padding:10px 8px; display:flex; flex-direction:column; justify-content:space-between; ${isToday ? 'border:2px solid #10b981; background:#f0fdf4;' : ''}">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <span style="font-weight:800; font-size:14px; font-family:'Outfit',sans-serif; color:${dayOfWeek === 0 ? '#dc2626' : (dayOfWeek === 6 ? '#2563eb' : '#0f172a')};">
              ${day}
            </span>
            ${isToday ? '<span class="badge bg-success" style="font-size:10px; padding:2px 6px; border-radius:6px;">오늘</span>' : ''}
          </div>

          <div style="display:flex; flex-direction:column; gap:4px; flex:1; justify-content:flex-start; margin-top:4px;">
            ${dayLeaves.map(l => {
              const isApproved = l.status === 'APPROVED';
              const bg = isApproved ? '#d1fae5' : '#fef3c7';
              const textCol = isApproved ? '#065f46' : '#92400e';
              const borderCol = isApproved ? '#6ee7b7' : '#fde68a';
              const icon = isApproved ? '🌴' : '⏳';

              return `
                <div style="background:${bg}; color:${textCol}; border:1px solid ${borderCol}; padding:4px 6px; border-radius:6px; font-size:11.5px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; box-shadow:0 1px 3px rgba(0,0,0,0.03);" title="${l.empName} (${l.type} - ${l.reason})">
                  ${icon} <strong>${l.empName}</strong> (${l.type})
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    // 마지막 주 남은 셀 채우기
    const totalCells = startDayOfWeek + totalDays;
    const remainingCells = (7 - (totalCells % 7)) % 7;
    for (let i = 0; i < remainingCells; i++) {
      html += `<div style="background:#f8fafc; min-height:115px;"></div>`;
    }

    html += `
        </div>
      </div>
    `;

    return html;
  }

  function renderCalendarList(leaveRequests) {
    const monthStr = `${currentCalYear}-${String(currentCalMonth).padStart(2, '0')}`;
    const monthLeaves = leaveRequests.filter(l => l.startDate.startsWith(monthStr) || l.endDate.startsWith(monthStr));

    if (monthLeaves.length === 0) {
      return `
        <div class="text-center py-6 text-muted" style="background:#f8fafc; border-radius:16px; padding:32px; border:1px solid #e2e8f0;">
          <i class="far fa-calendar-times mb-2" style="color:#cbd5e1; font-size:36px;"></i>
          <p class="mb-0 font-bold" style="color:#64748b;">${currentCalYear}년 ${currentCalMonth}월에는 등록된 연차 유급휴가 일정이 없습니다.</p>
        </div>
      `;
    }

    return `
      <div class="leave-timeline-list">
        ${monthLeaves.map(l => {
          const d = new Date(l.startDate);
          const dayName = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
          const isApproved = l.status === 'APPROVED';

          return `
            <div class="timeline-item ${isApproved ? 'item-approved' : 'item-pending'}" style="background:#ffffff; border:1.5px solid ${isApproved ? '#bbf7d0' : '#fde68a'}; border-radius:14px; padding:14px 18px; margin-bottom:12px; display:flex; align-items:center; gap:16px; box-shadow:0 2px 8px rgba(15,23,42,0.03);">
              <div style="background:${isApproved ? '#eff6ff' : '#fffbeb'}; border:1px solid ${isApproved ? '#bfdbfe' : '#fde68a'}; padding:8px 12px; border-radius:10px; text-align:center; min-width:64px;">
                <span style="font-weight:800; font-size:15px; color:#1e293b; font-family:'Outfit',sans-serif; display:block;">${l.startDate.substring(5)}</span>
                <span style="font-size:11px; font-weight:700; color:${d.getDay() === 0 ? '#dc2626' : (d.getDay() === 6 ? '#2563eb' : '#64748b')};">(${dayName})</span>
              </div>
              <div style="flex:1;">
                <div class="d-flex align-items-center gap-2 mb-1">
                  <strong style="font-size:15px; color:#0f172a;">${l.empName}</strong>
                  <span class="badge ${l.role.includes('약사') ? 'bg-primary' : 'bg-secondary'}" style="font-size:11px; padding:3px 6px; border-radius:6px;">${l.role}</span>
                  <span class="badge ${isApproved ? 'bg-success' : 'bg-warning text-dark'}" style="font-size:11px; padding:3px 8px; border-radius:6px;">
                    ${isApproved ? '<i class="fas fa-check me-1"></i>승인 완료' : '<i class="fas fa-clock me-1"></i>약국장 결재 대기'}
                  </span>
                </div>
                <div style="font-size:13px; color:#475569;">
                  <span class="badge" style="background:#eff6ff; color:#1e40af; border:1px solid #bfdbfe; font-size:11px; padding:3px 6px; border-radius:4px; margin-right:6px;">${l.type} (${l.daysCount}일)</span>
                  ${l.reason}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function setCalViewMode(mode) {
    calViewMode = mode;
    render('module-content');
  }

  function changeCalMonth(delta) {
    currentCalMonth += delta;
    if (currentCalMonth > 12) {
      currentCalMonth = 1;
      currentCalYear++;
    } else if (currentCalMonth < 1) {
      currentCalMonth = 12;
      currentCalYear--;
    }
    render('module-content');
  }

  function updateWeeklyHours(empId, val) {
    const currUser = window.SheetsSync.getCurrentUser();
    if (!currUser || currUser.role !== '약국장') return;
    const hours = Math.max(15, Math.min(40, Math.round((parseFloat(val) || 40) * 10) / 10));
    const emps = window.SheetsSync.getEmployees() || [];
    const target = emps.find(e => e.id === empId);
    if (!target) return;
    target.weeklyHours = hours;
    target.updatedAt = Date.now();
    window.SheetsSync.saveEmployees(emps);
    if (typeof window.SheetsSync.pushToCloud === 'function') window.SheetsSync.pushToCloud();
    render('module-content');
  }

  function updateLeaveHoursHint() {
    const inp = document.getElementById('inline-leave-hours');
    const hint = document.getElementById('inline-leave-hours-equiv');
    const typeEl = document.getElementById('inline-leave-type');
    const h = inp ? (parseFloat(inp.value) || 0) : 0;
    const d = Math.round((h / 8) * 100) / 100;
    if (hint) hint.textContent = `(= ${d}일 환산)`;
    if (typeEl) typeEl.value = `연차 (${h}시간)`;
  }

  function applyQuickLeaveHours(hours) {
    const inp = document.getElementById('inline-leave-hours');
    if (inp) {
      inp.value = hours;
      updateLeaveHoursHint();
    }
  }

  function autoFillScheduledHours(silent = false) {
    const empIdEl = document.getElementById('inline-leave-emp-id');
    const startEl = document.getElementById('inline-leave-start');
    const endEl = document.getElementById('inline-leave-end');
    const hoursEl = document.getElementById('inline-leave-hours');
    if (!empIdEl || !startEl || !endEl || !hoursEl) return;

    const empId = empIdEl.value.trim();
    const startStr = startEl.value;
    const endStr = endEl.value || startStr;
    if (!empId || !startStr) return;

    const schedules = (window.SheetsSync.getData().schedule) || [];
    const matched = schedules.filter(r =>
      r && r.empId === empId && r.date && r.date >= startStr && r.date <= endStr && r.shift !== 'OFF' && r.shift !== 'LEAVE'
    );

    if (matched.length > 0) {
      let sumHours = 0;
      matched.forEach(r => {
        const brk = (r.breakHours !== undefined && r.breakHours !== null && !isNaN(r.breakHours)) ? Number(r.breakHours) : 1.0;
        const h = window.LaborCalculator ? window.LaborCalculator.calculateShiftNetHours(r.startTime, r.endTime, r.shift, brk) : 8;
        sumHours += h;
      });
      sumHours = Math.round(sumHours * 10) / 10;
      if (sumHours > 0) {
        hoursEl.value = sumHours;
        updateLeaveHoursHint();
        if (!silent) {
          alert(`📅 해당 기간 스케줄(${matched.length}일)의 예정 실근로시간 총 ${sumHours}시간이 자동 입력되었습니다!`);
        }
        return;
      }
    }

    if (!silent) {
      alert('ℹ️ 해당 날짜에 등록된 근무 스케줄이 없습니다. 위 빠른 버튼(5h·6h·8h·12h 등)이나 직접 입력으로 시간을 지정해 주세요.');
    }
  }

  return {
    render,
    toggleInlineLeaveForm,
    submitLeaveApplication,
    changeCalMonth,
    setCalViewMode,
    approveLeaveRequest,
    rejectLeaveRequest,
    bulkApprove,
    bulkDelete,
    updateSelectedCount,
    toggleSelectAll,
    updateWeeklyHours,
    updateLeaveHoursHint,
    applyQuickLeaveHours,
    autoFillScheduledHours
  };
})();
