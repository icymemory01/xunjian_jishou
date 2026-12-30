import { state } from '../store.js';
import { esc, fmtNum, icon } from '../ui.js';

export async function helpView() {
  const boot = state.bootstrap || {};
  const rules = (boot.dictionaries && boot.dictionaries.price_rules) || [];
  const contact = boot.operatorContact || '';
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `
    <div class="container page-narrow">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>帮助与规则</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">帮助与规则</h1>
          <p class="page-sub">平台是什么、不是什么；急售区规则与风险提示；发布规范与禁止行为；争议处理流程与联系方式。规则公开化、处置留痕、拦截可申诉。</p>
        </div>
        <div class="page-head-actions"><a class="btn btn-outline" href="https://xunjian.wwyl-room.cn/" target="_blank" rel="noopener">常规货源（xunjian）↗</a><a class="btn btn-primary" href="#/seller/publish">发布急售货源</a></div>
      </div>

      <div class="help-nav">
        <a href="#help-what">平台定位</a><a href="#help-urgent">急售区规则</a><a href="#help-publish">发布规范</a><a href="#help-price">异常低价</a><a href="#help-credit">信用自检</a><a href="#help-dispute">争议处理</a><a href="#help-knowledge">现场看货</a>
      </div>

      <div class="help-section card" id="help-what">
        <h2>平台是什么、不是什么</h2>
        <p class="help-lead"><strong>一句话定位：</strong>寻建体系下的钢材急售专区，专门承接钢材尾货、余料、旧库存等急售、低价、状态不确定货源的“信息撮合 + 风险分级展示”。常规新货与质保资料齐全的货源请前往 xunjian.wwyl-room.cn。</p>
        <div class="help-two-col">
          <div>
            <h3>平台做什么</h3>
            <ul>
              <li>提供货源信息的发布、展示、检索、筛选与排序。</li>
              <li>提供买卖双方的联系通道（联系方式、留言、意向表达、收藏、举报 / 信息存疑标记）。</li>
              <li>提供用途分级标识，让用户清楚知道“这批急售货在什么场景合适”。</li>
              <li>提供基于行情的异常低价识别与自动拦截，拦截后可补充说明并申诉。</li>
              <li>提供卖家信用自检与违规记录展示；提供 VIP 信息服务与数据统计。</li>
            </ul>
          </div>
          <div>
            <h3>平台不做什么</h3>
            <ul>
              <li>不做自营、不囤货、不代采代销，不介入任何贸易环节。</li>
              <li>不设资金池、不做担保交易、不代收代付、不参与结算。</li>
              <li>不提供质检报告、不出具质量结论、不对锈蚀程度作“可用 / 不可用”判定。</li>
              <li>不承诺实地勘察、不承诺定期抽查、不承诺现场复核。</li>
              <li>不以钢厂编号、质保书编号、视频画面作为平台背书依据。</li>
            </ul>
          </div>
        </div>
        <div class="notice notice-neutral">平台与买卖双方责任划分：卖家对信息真实性负责；平台只做形式核查、风险标识与信用留痕，不担保真实性；买家负责阅读描述、主动问询、留存沟通记录并自行验货；交易、议价、交割与履约由双方线下自主完成。</div>
      </div>

      <div class="help-section card" id="help-urgent">
        <h2>急售区规则与风险提示</h2>
        <ul>
          <li><strong>独立成站：</strong>本平台只做急售，不发布、不展示常规新货货源；常规新货和质保资料齐全的货源在 xunjian.wwyl-room.cn。进入急售区即告知“低价、状态不确定”。</li>
          <li><strong>平台未做实物质检：</strong>货源状态以实物为准；平台不背书锈蚀状态，不出具“可用 / 不可用”判断。详情页顶部固定风险提示，并列出适用 / 不适用场景。</li>
          <li><strong>用途分级：</strong>宽松档包括自建房、小平屋（临时设施）、临时围挡、垫层、非受力或次要构件等；严格档包括桥梁、隧道、市政主干、公共建筑、大型重点工程等。严格档项目不展示急售货源，请前往 xunjian.wwyl-room.cn 查看常规合规货源；严格档需求方主动查看急售区需二次确认已知悉风险。</li>
          <li><strong>卖家选择适用场景标签，而不是质量等级标签。</strong>不简单把货分为“好货 / 坏货”，由买家结合自身用途核对。</li>
          <li><strong>详情页必须讲清：</strong>基本参数、状态描述（存放时长、锈蚀外观、形态 / 捆扎、是否混规格）、资料情况（有无质保资料、有无编号标识、是否可现场看货、是否可小批试提）、交易意向（期望价格、是否可议、是否需自提、联系方式）。</li>
          <li><strong>禁止行为：</strong>不上传伪造的质保资料、编号照片或“官方截图”作为担保素材；图片和视频只作为卖家自行展示，平台不对其真实性作判断、也不作为信用加分项；不发布来源不明、无法说明来源的物资。</li>
        </ul>
      </div>

      <div class="help-section card" id="help-publish">
        <h2>发布规范与禁止行为</h2>
        <ol>
          <li>发布流程四步：基本信息、状态描述、资料情况、交易意向。低门槛但不空白——不要求提交质检资料，但影响判断的信息要讲清楚。</li>
          <li>同一卖家短期内不重复发布高度相似货源；不频繁改价、不频繁改描述。出现上述行为会进入观察名单，观察原因在卖家信用面板展示。</li>
          <li>描述使用事实陈述，避免“质量好”“几乎全新”等主观结论；不使用虚假、引人误解的素材。</li>
          <li>卖家应承诺信息来源合法；无法说明来源的货源会被拒绝展示或下架。</li>
          <li>禁止利用极低价格引流后加价、换货或要求线下提前支付保证金 / 定金；遇到此类情况请举报。</li>
        </ol>
      </div>

      <div class="help-section card" id="help-price">
        <h2>异常低价识别、自动拦截与申诉</h2>
        <p>价格本身是最容易量化、也最能反映风险的信号。平台以公开、可长期维护的品类参考区间作为参照，而不是简单要求卖家在固定区间内选价（强制区间可能把劣质货“洗”成看似合理的价格）。</p>
        <ul>
          <li><strong>正常区间：</strong>报价不低于同品类参考下限。</li>
          <li><strong>可解释低价区间：</strong>参考下限 × 可解释下限比例（当前默认 65%）至参考下限；需要填写低价原因，系统标记“低于参考区间”，并在综合排序中作为描述完整度与风险因素考虑。</li>
          <li><strong>异常区间：</strong>低于参考下限 × 可解释下限比例；系统自动拦截，不公开展示。卖家到卖家中心提交申诉说明，由平台运营复核：恢复上架，或维持拦截并下架。</li>
        </ul>
        <p>所有拦截与申诉记录进入卖家信用档案。平台优先“下架并要求补充说明”，而不是直接删除，给真实急售者一次解释机会；被拦截卖家可申诉，运营按描述完整度、历史信用等决定是否恢复。</p>
        <div class="price-rules-inline">
          ${rules.map((r) => `<span class="tag">${esc(r.category)} ¥${esc(fmtNum(r.market_low))}–${esc(fmtNum(r.market_high))}/吨</span>`).join('')}
        </div>
        <p class="small muted">参考区间为演示用并由平台运营维护，仅用于风险提示，不是成交价、不构成价格承诺。</p>
      </div>

      <div class="help-section card" id="help-credit">
        <h2>卖家信用自检规则</h2>
        <p>平台自检的对象是“人和信息”，不是货。信用展示同时给出分值与等级（A 优秀 / B 良好 / C 一般 / D 偏低），并展示可解释指标：已核实违规次数、被拦截次数、平均响应时长等。</p>
        <ul>
          <li><strong>基础分 70 分</strong>；资料完整度最多 +10；账号时长最多 +10（每满 30 天 +1，按注册时长计）；留言平均响应 ≤24 小时 +5，＞72 小时 -5（无回复数据时 0）。</li>
          <li><strong>已核实违规：</strong>按运营核实的违规记录扣分，单次 1–30 分，合计最多 -40。</li>
          <li><strong>观察名单：</strong>疑似重复发布相似货源、近 30 天频繁改价（≥3 次）、图片与其他货源重复、近 7 天高频发布（≥5 条）；每个原因 -3，最多 -9。观察只约束排序与提示，不自动等于违规。</li>
          <li><strong>不作为加分项：</strong>有视频、有编号、有质保书照片不换算为信用加分，因为这些素材本身可伪造，加分会诱导造假。</li>
          <li><strong>信用改进：</strong>保持资料与描述完整、及时回复留言、避免频繁改价与重复发布、如实说明低价原因、上传自行拍摄且不重复的图片。</li>
        </ul>
        <p class="small muted">信用分与等级为平台规则测算展示，不构成平台担保，不代表货品质量，也不替代司法信用或第三方检测结论。</p>
      </div>

      <div class="help-section card" id="help-dispute">
        <h2>争议处理流程与联系方式</h2>
        <p>平台不裁判质量，只裁判规则：不判断货好不好，只判断卖家有没有如实描述、有没有违反发布规则。</p>
        <ol>
          <li>买家发现描述与实物不符、疑似伪造素材、来源不明或价格欺诈等问题，在货源详情页使用“举报”或“信息存疑”一键标记。</li>
          <li>平台运营核对发布描述、图片与沟通记录，必要时应要求卖家补充说明。</li>
          <li>存在明显隐瞒或违反发布规则的：货源下架、扣分、限制发布；情节严重者清退。</li>
          <li>不存在隐瞒、仅属正常议价或正常使用损耗认知差异的：引导双方线下协商，平台提供沟通记录作为依据。</li>
          <li>被拦截或处罚的卖家可在卖家中心提交申诉说明；运营按描述完整度、历史信用等复核，所有拦截与申诉记录进入卖家信用档案。</li>
        </ol>
        <div class="notice notice-info" style="margin-top:12px"><strong>联系方式：</strong>${contact ? esc(contact) : '可通过货源详情页的举报 / 信息存疑入口，或卖家中心的留言功能向平台反馈；平台运营会在工作时间内处理。'}</div>
      </div>

      <div class="help-section card" id="help-knowledge">
        <h2>现场看货要点与锈蚀外观常识（中性知识）</h2>
        <p>平台不给出“可用 / 不可用”结论。以下仅为中性看货提示，帮助买家自行收集信息：</p>
        <ul>
          <li><strong>核对数量与规格：</strong>查看过磅单 / 点数、直径、长度、是否混规格；短尺余料注意长度区间与端头弯折。</li>
          <li><strong>观察锈蚀：</strong>区分表面浮锈、局部锈斑与明显锈层；注意积水、外层粘连、截面损失、锈坑等迹象。是否满足使用要求请咨询结构专业人员或委托第三方检测。</li>
          <li><strong>资料核对：</strong>质保书、编号标识只能作为线索；编号和视频可能伪造，平台不背书，请自行核验原件并留存记录。</li>
          <li><strong>用途适配：</strong>桥梁、隧道、市政主干、公共建筑和大型重点工程对材料有强制要求，请勿使用状态不确定的急售货；其他用途也应由买方自行判断。</li>
          <li><strong>交易安全：</strong>平台不代收代付、不设资金池、不做担保交易；请勿向陌生账号提前支付“保证金”“定金”或向个人账户大额转账；建议现场看货、签订书面约定并保留沟通记录。</li>
        </ul>
      </div>

      <div class="help-section card">
        <h2>免责表述说明</h2>
        <p class="small muted">本页为平台规则与信息展示说明，用于向用户公开平台定位、责任边界与争议处理方式，不构成法律意见；具体法律文本需由专业人员审核后确定，并以平台正式公示文本为准。示例页面中的企业、货源、价格、信用与公告均为虚构演示数据。</p>
      </div>
    </div>`;
  return { el, title: '帮助与规则 · 寻建' };
}
