(function () {
  // 50 câu hỏi chuyên sâu bám sát Giáo trình Lý luận chung về Nhà nước và Pháp luật (ĐH Luật Hà Nội)
  // Ưu tiên tăng cường Chương 4: Ý thức pháp luật, văn hóa pháp lý, thực hiện pháp luật (26 câu)
  // Format: [topic, level, prompt, options, answerIdx, explanation, hluChapter, is2025Update]
  const rows = [
    // ==================== CHƯƠNG 1: NGUỒN GỐC, BẢN CHẤT, BỘ MÁY NHÀ NƯỚC (6 câu) ====================
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Giáo trình Lý luận chung về NN & PL (ĐH Luật Hà Nội), học thuyết phi mác-xít nào cho rằng nhà nước ra đời từ sự thỏa thuận giữa các cá nhân nhằm bảo vệ quyền tự nhiên?',
      [
        'Thuyết khế ước xã hội.',
        'Thuyết thần quyền.',
        'Thuyết gia trưởng.',
        'Thuyết bạo lực.'
      ],
      0,
      'Thuyết khế ước xã hội (T. Hobbes, J. Locke, J.J. Rousseau) giải thích nhà nước hình thành dựa trên hợp đồng/thỏa thuận xã hội để bảo vệ quyền tự do, tài sản và trật tự chung.',
      'hlu_ch1',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Trong bộ ba yếu tố cấu thành "hình thức nhà nước", yếu tố nào phản ánh cách thức tổ chức và thực hiện quyền lực nhà nước ở trung ương?',
      [
        'Hình thức chính thể.',
        'Hình thức cấu trúc lãnh thổ.',
        'Chế độ chính trị.',
        'Chức năng đối nội.'
      ],
      0,
      'Hình thức chính thể chỉ cách thức và trình tự thành lập các cơ quan tối cao của quyền lực nhà nước, mối quan hệ giữa chúng và sự tham gia của nhân dân.',
      'hlu_ch1',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Sự khác biệt căn bản giữa chính thể Cộng hòa tổng thống và Cộng hòa đại nghị nằm ở yếu tố nào?',
      [
        'Cách thành lập và trách nhiệm của Chính phủ (hành pháp): ở CH tổng thống, Tổng thống vừa là nguyên thủ vừa đứng đầu hành pháp, không chịu trách nhiệm chính trị trước Nghị viện.',
        'CH tổng thống không có Nghị viện lập pháp.',
        'CH đại nghị do Vua truyền ngôi theo thế tập.',
        'CH tổng thống luôn là nhà nước liên bang.'
      ],
      0,
      'Ở CH tổng thống (vd: Hoa Kỳ), hành pháp và lập pháp độc lập tương đối; ở CH đại nghị (vd: Đức, Ấn Độ), Chính phủ thành lập từ đa số trong Nghị viện và chịu trách nhiệm trước Nghị viện.',
      'hlu_ch1',
      false
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Giáo trình ĐH Luật Hà Nội, hai thuộc tính tạo nên bản chất của mọi nhà nước trong lịch sử là gì?',
      [
        'Tính giai cấp và tính xã hội.',
        'Tính lập pháp và tính tư pháp.',
        'Tính tự nguyện và tính cưỡng chế.',
        'Tính dân tộc và tính quốc tế.'
      ],
      0,
      'Mọi nhà nước đều thống nhất biện chứng giữa tính giai cấp (bảo vệ lợi ích giai cấp thống trị) và tính xã hội (quản lý công việc chung vì sự tồn tại, phát triển của cộng đồng).',
      'hlu_ch1',
      false
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Dấu hiệu nào giúp phân biệt chính xác "cơ quan nhà nước" với "tổ chức xã hội" trong hệ thống chính trị?',
      [
        'Cơ quan nhà nước mang quyền lực nhà nước, hoạt động theo quy định pháp luật và quyết định có tính bắt buộc chung được bảo đảm bằng cưỡng chế nhà nước.',
        'Cơ quan nhà nước có số lượng thành viên lớn hơn tổ chức xã hội.',
        'Tổ chức xã hội không được có điều lệ hoạt động.',
        'Cơ quan nhà nước không cần tuân theo Hiến pháp.'
      ],
      0,
      'Theo ĐH Luật Hà Nội, dấu hiệu đặc trưng nhất của cơ quan nhà nước là có thẩm quyền mang tính quyền lực nhà nước (ban hành văn bản pháp luật/áp dụng pháp luật và cưỡng chế thi hành).',
      'hlu_ch1',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Điểm giống nhau giữa chức năng lập pháp, hành pháp và tư pháp là đều thuộc hình thức thực hiện quyền lực nhà nước, nhưng khác nhau ở nội dung cốt lõi. Nhận định nào sau đây ĐÚNG?',
      [
        'Lập pháp xây dựng luật; hành pháp tổ chức thực hiện luật và quản lý hành chính; tư pháp xét xử, bảo vệ công lý và quyền con người.',
        'Hành pháp ban hành Hiến pháp; tư pháp quản lý ngân sách.',
        'Lập pháp trực tiếp xét xử các vụ án hình sự.',
        'Tư pháp quyết định chủ trương đối ngoại tối cao.'
      ],
      0,
      'Ba nhánh quyền lực thực hiện ba chức năng cơ bản: lập pháp (làm luật), hành pháp (tổ chức thi hành luật & điều hành xã hội), tư pháp (xét xử, giải quyết tranh chấp, bảo vệ công lý).',
      'hlu_ch1',
      false
    ],

    // ==================== CHƯƠNG 2: NHÀ NƯỚC PHÁP QUYỀN XHCN VIỆT NAM (6 câu) ====================
    [
      'Nhà nước học',
      'Nhận biết',
      'Đặc trưng cốt lõi của Nhà nước pháp quyền xã hội chủ nghĩa Việt Nam theo Điều 2 Hiến pháp 2013 về tổ chức quyền lực nhà nước là gì?',
      [
        'Quyền lực nhà nước là thống nhất, có sự phân công, phối hợp, kiểm soát giữa các cơ quan nhà nước trong việc thực hiện các quyền lập pháp, hành pháp, tư pháp.',
        'Tam quyền phân lập tuyệt đối, các cơ quan tách rời nhau hoàn toàn.',
        'Tập trung toàn bộ quyền lực vào một cá nhân đứng đầu hành pháp.',
        'Không cần kiểm soát quyền lực giữa các cơ quan nhà nước.'
      ],
      0,
      'Khác với mô hình tam quyền phân lập tuyệt đối ở nhà nước tư sản, Nhà nước pháp quyền XHCN Việt Nam tổ chức quyền lực theo nguyên tắc thống nhất có phân công, phối hợp và kiểm soát.',
      'hlu_ch2',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Giáo trình ĐH Luật Hà Nội, trong Nhà nước pháp quyền XHCN Việt Nam, văn bản pháp lý nào giữ vị trí tối cao, là cơ sở để ban hành và kiểm tra tính hợp pháp của mọi văn bản khác?',
      [
        'Hiến pháp.',
        'Nghị định của Chính phủ.',
        'Thông tư của Bộ trưởng.',
        'Quyết định cá biệt của UBND cấp xã.'
      ],
      0,
      'Tính tối cao của Hiến pháp và pháp luật là trụ cột hàng đầu của Nhà nước pháp quyền; mọi văn bản dưới Hiến pháp không được trái với Hiến pháp.',
      'hlu_ch2',
      false
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Nhận định nào sau đây thể hiện ĐÚNG nguyên tắc "tất cả quyền lực nhà nước thuộc về Nhân dân" trong Nhà nước pháp quyền XHCN Việt Nam?',
      [
        'Nhân dân thực hiện quyền lực nhà nước bằng dân chủ trực tiếp và dân chủ đại diện thông qua Quốc hội, HĐND và các cơ quan khác của Nhà nước.',
        'Nhân dân chỉ được thực hiện quyền lực khi tham gia Quốc hội.',
        'Cơ quan nhà nước có toàn quyền quyết định mà không chịu sự giám sát của Nhân dân.',
        'Chỉ công dân có tài sản lớn mới có quyền bầu cử, ứng cử.'
      ],
      0,
      'Điều 6 Hiến pháp 2013 quy định Nhân dân thực hiện quyền lực nhà nước bằng dân chủ trực tiếp, bằng dân chủ đại diện thông qua Quốc hội, HĐND và các cơ quan khác của Nhà nước.',
      'hlu_ch2',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Vì sao nói Nhà nước pháp quyền XHCN Việt Nam bảo đảm "sự tôn trọng và bảo vệ quyền con người, quyền công dân"?',
      [
        'Các quyền con người, quyền công dân về chính trị, dân sự, kinh tế, văn hóa, xã hội được công nhận, tôn trọng, bảo vệ, bảo đảm theo Hiến pháp và pháp luật; chỉ bị hạn chế theo quy định của luật trong trường hợp cần thiết.',
        'Quyền công dân chỉ được quy định trong thông tư nội bộ.',
        'Cơ quan hành chính có thể tùy nghi hạn chế quyền con người bằng công văn.',
        'Quyền con người không áp dụng cho người nước ngoài cư trú hợp pháp.'
      ],
      0,
      'Điều 14 Hiến pháp 2013 khẳng định quyền con người, quyền công dân chỉ có thể bị hạn chế theo quy định của LUẬT trong trường hợp cần thiết vì lý do quốc phòng, an ninh, trật tự, đạo đức, sức khỏe cộng đồng.',
      'hlu_ch2',
      false
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Nguyên tắc "pháp luật tối cao" trong Nhà nước pháp quyền đòi hỏi điều gì đối với chính bản thân Nhà nước và cán bộ, công chức?',
      [
        'Nhà nước quản lý xã hội bằng pháp luật, đồng thời chính các cơ quan nhà nước và cán bộ cũng phải phục tùng pháp luật, chịu trách nhiệm khi vi phạm.',
        'Chỉ công dân phải tuân thủ pháp luật, còn cơ quan nhà nước được miễn trừ.',
        'Cán bộ quản lý được phép ưu tiên lệ nội bộ hơn luật của Quốc hội.',
        'Pháp luật chỉ điều chỉnh quan hệ dân sự, không điều chỉnh cơ quan công quyền.'
      ],
      0,
      'Trong Nhà nước pháp quyền, "quyền lực bị ràng buộc bởi pháp luật" (chống lạm quyền, tùy tiện); cả nhà nước và công dân đều bình đẳng trước pháp luật.',
      'hlu_ch2',
      false
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Trong giai đoạn 2025–2026, việc tinh gọn bộ máy hành chính, tổ chức chính quyền địa phương 2 cấp và đổi mới xây dựng, thi hành pháp luật theo Nghị quyết 66-NQ/TW hướng tới mục tiêu nào của Nhà nước pháp quyền XHCN Việt Nam?',
      [
        'Xây dựng nhà nước kiến tạo phát triển, hiệu lực – hiệu quả, lấy người dân và doanh nghiệp làm trung tâm, thượng tôn Hiến pháp và pháp luật.',
        'Giảm vai trò của Quốc hội trong lập pháp.',
        'Xóa bỏ hoàn toàn cơ chế giám sát của Mặt trận Tổ quốc.',
        'Quay lại cơ chế hành chính bao cấp nhiều tầng nấc.'
      ],
      0,
      'Cải cách thể chế và tinh gọn bộ máy giai đoạn 2025–2026 nhằm nâng cao hiệu lực, hiệu quả quản trị quốc gia, tháo gỡ điểm nghẽn pháp lý và bảo đảm quyền lợi chính đáng của Nhân dân.',
      'hlu_ch2',
      true
    ],

    // ==================== CHƯƠNG 3: HÌNH THỨC, NGUỒN, QUY PHẠM & QUAN HỆ PL (6 câu) ====================
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo Giáo trình ĐH Luật Hà Nội, ba bộ phận hợp thành cấu trúc logic kinh điển của một quy phạm pháp luật gồm những phần nào?',
      [
        'Giả định, quy định và chế tài.',
        'Mở bài, thân bài và kết luận.',
        'Chủ thể, khách thể và nội dung.',
        'Hành vi, hậu quả và lỗi.'
      ],
      0,
      'Cấu trúc logic đầy đủ của quy phạm pháp luật gồm: Giả định (ai? điều kiện nào?) — Quy định (được làm/phải làm/cấm làm gì?) — Chế tài (hậu quả bất lợi nếu vi phạm?).',
      'hlu_ch3',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Trong quy phạm: "Người nào cố ý gây thương tích cho người khác mà tỷ lệ tổn thương cơ thể từ 11% đến 30% thì bị phạt cải tạo không giam giữ đến 03 năm hoặc phạt tù từ 06 tháng đến 03 năm", bộ phận "bị phạt cải tạo không giam giữ đến 03 năm hoặc phạt tù từ 06 tháng đến 03 năm" là gì?',
      [
        'Chế tài.',
        'Giả định.',
        'Quy định.',
        'Khách thể quan hệ pháp luật.'
      ],
      0,
      'Phần nêu biện pháp xử lý/hậu quả bất lợi mà Nhà nước áp dụng khi chủ thể không thực hiện đúng mệnh lệnh của quy phạm chính là bộ phận chế tài (quy định cấm được ẩn đi trong điều luật hình sự).',
      'hlu_ch3',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Một điều luật cụ thể trong văn bản quy phạm pháp luật có nhất thiết phải thể hiện đủ cả 3 bộ phận giả định, quy định và chế tài ngay trong cùng một câu hay không?',
      [
        'Không nhất thiết; một bộ phận có thể được ẩn đi hoặc nằm ở điều khoản, văn bản quy phạm pháp luật khác.',
        'Bắt buộc phải luôn đủ 3 phần trong mọi câu văn pháp luật.',
        'Chỉ văn bản của Chính phủ mới được tách bộ phận.',
        'Quy phạm pháp luật không bao giờ có phần giả định.'
      ],
      0,
      'Trong kỹ thuật lập pháp thực tế, quy phạm pháp luật có thể chỉ nêu trực tiếp 1–2 bộ phận; phần còn lại được suy luận hoặc quy định ở điều khoản/văn bản khác (tránh trùng lặp).',
      'hlu_ch3',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Ba yếu tố cấu thành một quan hệ pháp luật gồm những gì?',
      [
        'Chủ thể, nội dung (quyền và nghĩa vụ pháp lý) và khách thể.',
        'Giả định, quy định và chế tài.',
        'Chủ thể, lỗi và thiệt hại thực tế.',
        'Văn bản luật, án lệ và tập quán.'
      ],
      0,
      'Quan hệ pháp luật gồm: Chủ thể (cá nhân, tổ chức tham gia), Nội dung (quyền và nghĩa vụ pháp lý của chủ thể) và Khách thể (lợi ích vật chất, tinh thần mà các bên hướng tới).',
      'hlu_ch3',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Theo lý luận chung về pháp luật, "sự kiện pháp lý" là gì và được chia thành hai nhóm lớn nào?',
      [
        'Sự kiện thực tế xảy ra phù hợp với giả định của quy phạm pháp luật làm phát sinh, thay đổi, chấm dứt quan hệ pháp luật; gồm Sự biến pháp lý và Hành vi pháp lý.',
        'Mọi hiện tượng tự nhiên xảy ra trên trái đất; gồm mưa và nắng.',
        'Chỉ là quyết định xét xử của Tòa án; gồm sơ thẩm và phúc thẩm.',
        'Mọi thỏa thuận miệng không có giá trị ràng buộc.'
      ],
      0,
      'Căn cứ vào ý chí con người, sự kiện pháp lý được chia thành: Hành vi pháp lý (hợp pháp hoặc bất hợp pháp — phụ thuộc ý chí) và Sự biến pháp lý (không phụ thuộc ý chí con người như thiên tai, cái chết tự nhiên).',
      'hlu_ch3',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Ông A qua đời do bệnh nặng để lại di sản, làm phát sinh quan hệ thừa kế giữa các con của ông. Sự kiện "ông A qua đời do bệnh nặng" thuộc loại sự kiện pháp lý nào?',
      [
        'Sự biến pháp lý (tuyệt đối).',
        'Hành vi pháp lý hợp pháp.',
        'Hành vi pháp lý bất hợp pháp.',
        'Quy phạm pháp luật tùy nghi.'
      ],
      0,
      'Chết do bệnh nặng xảy ra ngoài ý chí chủ quan của con người nhưng được pháp luật gắn với hệ quả làm phát sinh quan hệ thừa kế → đây là sự biến pháp lý.',
      'hlu_ch3',
      false
    ],

    // ==================== CHƯƠNG 4: Ý THỨC PHÁP LUẬT, VĂN HÓA PHÁP LÝ, THỰC HIỆN PL (26 câu) ====================
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo Giáo trình Lý luận chung về NN & PL (ĐH Luật Hà Nội), "ý thức pháp luật" là gì?',
      [
        'Tổng thể những học thuyết, tư tưởng, quan điểm, quan niệm, thái độ, tình cảm, sự đánh giá của con người về pháp luật và thực tiễn pháp lý.',
        'Chỉ là việc ghi nhớ thuộc lòng các điều khoản của Bộ luật Hình sự.',
        'Tập hợp toàn bộ các bản án đã có hiệu lực pháp luật.',
        'Các biện pháp cưỡng chế do Tòa án áp dụng.'
      ],
      0,
      'Ý thức pháp luật là một hình thái ý thức xã hội, bao gồm cả mặt nhận thức lý tính (tư tưởng pháp luật) và mặt tình cảm, thái độ tâm lý (tâm lý pháp luật).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Xét về cơ cấu nội tại, ý thức pháp luật gồm hai bộ phận cơ bản nào?',
      [
        'Tâm lý pháp luật và hệ tư tưởng pháp luật.',
        'Luật nội dung và luật hình thức.',
        'Giả định và chế tài.',
        'Hành vi và hậu quả thiệt hại.'
      ],
      0,
      'Cơ cấu ý thức pháp luật gồm: Tâm lý pháp luật (tình cảm, cảm xúc, thái độ, thói quen tự phát) và Hệ tư tưởng pháp luật (quan điểm, học thuyết, tri thức pháp lý có tính hệ thống).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Điểm khác biệt cơ bản giữa "hệ tư tưởng pháp luật" và "tâm lý pháp luật" là gì?',
      [
        'Hệ tư tưởng pháp luật là tầng sâu hơn, có tính hệ thống, khoa học và được phản ánh qua các học thuyết, quan điểm; còn tâm lý pháp luật mang tính cảm tính, tự phát và hình thành trực tiếp qua đời sống.',
        'Tâm lý pháp luật chỉ tồn tại ở thẩm phán, luật sư.',
        'Hệ tư tưởng pháp luật không bao giờ chịu ảnh hưởng của điều kiện kinh tế – xã hội.',
        'Tâm lý pháp luật hoàn toàn giống với quy phạm pháp luật.'
      ],
      0,
      'Tâm lý pháp luật bền vững nhưng tự phát và có thể sai lệch; hệ tư tưởng pháp luật có khả năng định hướng, khái quát hóa bản chất và quy luật phát triển của pháp luật.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Căn cứ vào chủ thể mang ý thức pháp luật, Giáo trình ĐH Luật Hà Nội phân loại ý thức pháp luật thành những cấp độ nào?',
      [
        'Ý thức pháp luật xã hội, ý thức pháp luật nhóm và ý thức pháp luật cá nhân.',
        'Ý thức hình sự, ý thức dân sự và ý thức hành chính.',
        'Ý thức sơ thẩm, phúc thẩm và giám đốc thẩm.',
        'Ý thức lập pháp và ý thức đối ngoại.'
      ],
      0,
      'Theo chủ thể có: ý thức pháp luật xã hội (chung toàn xã hội), ý thức pháp luật nhóm (từng tầng lớp, nghề nghiệp) và ý thức pháp luật cá nhân (từng người cụ thể).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo trình độ, mức độ nhận thức pháp luật, ý thức pháp luật được chia thành những loại nào?',
      [
        'Ý thức pháp luật thông thường, ý thức pháp luật lý luận (khoa học) và ý thức pháp luật nghề nghiệp.',
        'Ý thức bắt buộc và ý thức tự nguyện.',
        'Ý thức thành văn và ý thức bất thành văn.',
        'Ý thức nội bộ và ý thức quốc tế.'
      ],
      0,
      'Ba cấp độ theo chiều sâu nhận thức: thông thường (từ kinh nghiệm sống hằng ngày), nghề nghiệp (của đội ngũ thẩm phán, kiểm sát viên, công an, luật sư) và lý luận/khoa học (của giới nghiên cứu).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Đội ngũ cán bộ, chiến sĩ Công an nhân dân, Kiểm sát viên, Thẩm phán có loại ý thức pháp luật đặc trưng nào gắn với hoạt động thực thi công vụ?',
      [
        'Ý thức pháp luật nghề nghiệp.',
        'Ý thức pháp luật tự phát.',
        'Ý thức pháp luật dân gian.',
        'Ý thức pháp luật thông thường.'
      ],
      0,
      'Ý thức pháp luật nghề nghiệp đòi hỏi hiểu sâu, chính xác pháp luật, có kỹ năng áp dụng pháp luật chuẩn mực và bản lĩnh nghề nghiệp vững vàng.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Nhận định nào phản ánh ĐÚNG mối quan hệ biện chứng giữa ý thức pháp luật và pháp luật?',
      [
        'Ý thức pháp luật là tiền đề tư tưởng để xây dựng và hoàn thiện pháp luật; ngược lại, pháp luật tác động trở lại củng cố, định hướng và nâng cao ý thức pháp luật.',
        'Pháp luật chỉ quyết định ý thức pháp luật theo một chiều, không có tác động ngược lại.',
        'Ý thức pháp luật luôn thay đổi chậm hơn và không thể đi trước pháp luật.',
        'Chỉ cần ban hành nhiều luật thì ý thức pháp luật tự động hoàn hảo.'
      ],
      0,
      'Ý thức pháp luật và pháp luật tác động hai chiều: nhà lập pháp xây dựng luật trên cơ sở ý thức pháp luật; luật đúng đắn, được thi hành công minh sẽ bồi đắp niềm tin pháp lý trong nhân dân.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo Giáo trình ĐH Luật Hà Nội, "văn hóa pháp lý" được hiểu chính xác là gì?',
      [
        'Tổng thể những giá trị vật chất và tinh thần do con người sáng tạo ra trong lĩnh vực pháp luật, bao gồm trình độ ý thức pháp luật, chất lượng pháp luật và thực tiễn hành xử theo pháp luật.',
        'Chỉ là phong tục, lễ hội truyền thống của địa phương.',
        'Chỉ là cách trang trí trụ sở Tòa án và cơ quan công quyền.',
        'Việc tổ chức các cuộc thi văn nghệ tuyên truyền.'
      ],
      0,
      'Văn hóa pháp lý rộng hơn ý thức pháp luật: nó bao hàm cả tri thức/tình cảm pháp lý lẫn hệ thống thiết chế, chuẩn mực văn bản và hành vi ứng xử hợp pháp trong thực tế.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Mối quan hệ giữa "văn hóa pháp lý" và "ý thức pháp luật" thể hiện ở điểm nào sau đây?',
      [
        'Ý thức pháp luật là bộ phận cốt lõi bên trong của văn hóa pháp lý, nhưng văn hóa pháp lý còn thể hiện ra bên ngoài qua chất lượng pháp luật, thiết chế và hành vi thực hiện pháp luật.',
        'Văn hóa pháp lý chỉ là một phần nhỏ nằm trong tâm lý pháp luật.',
        'Hai khái niệm hoàn toàn tách rời nhau.',
        'Có ý thức pháp luật cao đồng nghĩa không bao giờ cần thiết chế thực thi pháp luật.'
      ],
      0,
      'Văn hóa pháp lý là thước đo tổng hợp sự phát triển pháp lý của một xã hội hay cá nhân (từ nhận thức → thái độ → chuẩn mực → hành vi thực tế).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Yếu tố nào sau đây KHÔNG phải là biểu hiện của văn hóa pháp lý cao ở người cán bộ thực thi pháp luật?',
      [
        'Vận dụng linh hoạt theo quan hệ cá nhân, nể nang để bỏ qua sai phạm của người quen.',
        'Tôn trọng quyền con người, quyền công dân khi giải quyết vụ việc.',
        'Giải thích rõ ràng căn cứ pháp lý, thái độ chuẩn mực, minh bạch với nhân dân.',
        'Tự giác chấp hành kỷ luật ngành và quy định của pháp luật.'
      ],
      0,
      'Văn hóa pháp lý đòi hỏi tính khách quan, liêm chính, công tâm và thượng tôn pháp luật; hành vi nể nang, thiên vị đi ngược lại hoàn toàn chuẩn mực văn hóa pháp lý.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Trong Giáo trình ĐH Luật Hà Nội, "thực hiện pháp luật" có 4 hình thức cơ bản nào?',
      [
        'Tuân thủ (tuân theo) pháp luật, thi hành (chấp hành) pháp luật, sử dụng pháp luật và áp dụng pháp luật.',
        'Ban hành, sửa đổi, bổ sung và bãi bỏ pháp luật.',
        'Tuyên truyền, kiểm tra, thanh tra và giám sát pháp luật.',
        'Khởi tố, điều tra, truy tố và xét xử.'
      ],
      0,
      'Bốn hình thức thực hiện pháp luật kinh điển: Tuân thủ (kiềm chế không làm điều cấm), Thi hành (tích cực làm điều bắt buộc), Sử dụng (tự do làm điều luật cho phép) và Áp dụng (cơ quan/người có thẩm quyền giải quyết vụ việc cụ thể).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Hình thức "tuân thủ pháp luật" (tuân theo pháp luật) gắn trực tiếp với loại quy phạm pháp luật nào?',
      [
        'Quy phạm cấm đoán (chủ thể kiềm chế không thực hiện hành vi pháp luật cấm).',
        'Quy phạm trao quyền (chủ thể có thể làm hoặc không làm).',
        'Quy phạm định nghĩa.',
        'Chỉ các quyết định cá biệt của Tòa án.'
      ],
      0,
      'Tuân thủ pháp luật là xử sự thụ động/kiềm chế: không làm những việc mà pháp luật cấm (vd: không vượt đèn đỏ, không nhận hối lộ, không trộm cắp).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Hình thức "thi hành pháp luật" (chấp hành pháp luật) gắn với loại quy phạm pháp luật nào?',
      [
        'Quy phạm bắt buộc (chủ thể chủ động, tích cực thực hiện nghĩa vụ pháp luật yêu cầu).',
        'Quy phạm cấm đoán.',
        'Quy phạm tùy nghi thuần túy.',
        'Quy phạm xung đột.'
      ],
      0,
      'Thi hành pháp luật là hành vi tích cực thực hiện nghĩa vụ pháp lý (vd: công dân đủ tuổi đăng ký nghĩa vụ quân sự, nộp thuế đúng hạn, đội mũ bảo hiểm khi đi xe máy).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Đặc trưng riêng có của hình thức "sử dụng pháp luật" so với "tuân thủ" và "thi hành" pháp luật là gì?',
      [
        'Chủ thể có quyền lựa chọn thực hiện hoặc không thực hiện quyền chủ thể do pháp luật trao cho.',
        'Chủ thể bị ép buộc phải làm ngay, không được từ chối.',
        'Chỉ cơ quan nhà nước có thẩm quyền mới được sử dụng pháp luật.',
        'Hành vi luôn mang tính bất lợi cho chủ thể.'
      ],
      0,
      'Trong sử dụng pháp luật (gắn với quy phạm cho phép/trao quyền), cá nhân/tổ chức tự do thực hiện hoặc từ bỏ quyền theo ý chí hợp pháp (vd: quyền khiếu nại, quyền lập di chúc, quyền kết hôn).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Công dân B tự nguyện gửi đơn tố cáo hành vi tham nhũng của một cán bộ đến cơ quan có thẩm quyền. Hành vi gửi đơn tố cáo của B thuộc hình thức thực hiện pháp luật nào?',
      [
        'Sử dụng pháp luật.',
        'Áp dụng pháp luật.',
        'Tuân thủ pháp luật.',
        'Thi hành pháp luật.'
      ],
      0,
      'Tố cáo là quyền của công dân được Hiến pháp và Luật Tố cáo trao cho; công dân chủ động thực hiện quyền này thuộc hình thức sử dụng pháp luật.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Cảnh sát giao thông lập biên bản và ra quyết định xử phạt vi phạm hành chính đối với người điều khiển xe máy vượt đèn đỏ. Hành vi của Cảnh sát giao thông thuộc hình thức thực hiện pháp luật nào?',
      [
        'Áp dụng pháp luật.',
        'Tuân thủ pháp luật.',
        'Sử dụng pháp luật.',
        'Giải thích pháp luật không chính thức.'
      ],
      0,
      'Cơ quan/người có thẩm quyền nhân danh Nhà nước căn cứ vào quy phạm pháp luật để ban hành quyết định cá biệt giải quyết vụ việc cụ thể chính là áp dụng pháp luật.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Anh C chấp hành nghiêm chỉnh việc không sử dụng điện thoại cầm tay khi đang điều khiển ô tô. Hành vi không dùng điện thoại này thuộc hình thức nào?',
      [
        'Tuân thủ pháp luật.',
        'Sử dụng pháp luật.',
        'Áp dụng pháp luật.',
        'Sáng tạo pháp luật.'
      ],
      0,
      'Không thực hiện hành vi mà pháp luật giao thông nghiêm cấm là biểu hiện rõ nét của hình thức tuân thủ pháp luật.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Doanh nghiệp D kê khai và nộp đầy đủ thuế thu nhập doanh nghiệp đúng thời hạn luật định. Đây là hình thức thực hiện pháp luật nào?',
      [
        'Thi hành (chấp hành) pháp luật.',
        'Sử dụng pháp luật.',
        'Áp dụng pháp luật.',
        'Áp dụng tương tự pháp luật.'
      ],
      0,
      'Nộp thuế là nghĩa vụ bắt buộc theo luật; chủ động hoàn thành nghĩa vụ đó là thi hành (chấp hành) pháp luật.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Bốn giai đoạn cơ bản của quá trình "áp dụng pháp luật" theo Giáo trình ĐH Luật Hà Nội gồm thứ tự nào?',
      [
        'Phân tích đánh giá tình tiết vụ việc → Lựa chọn quy phạm pháp luật tương ứng → Ra quyết định áp dụng pháp luật → Tổ chức thực hiện quyết định.',
        'Ra quyết định → Phân tích tình tiết → Lựa chọn quy phạm → Bãi bỏ văn bản.',
        'Tổ chức cưỡng chế → Ban hành luật mới → Xét xử → Ghi biên bản.',
        'Lựa chọn quy phạm → Công bố án lệ → Thu thuế → Thanh tra.'
      ],
      0,
      'Trình tự logic chuẩn: (1) Phân tích, làm sáng tỏ tình tiết vụ việc; (2) Lựa chọn quy phạm pháp luật & giải thích đúng; (3) Ban hành văn bản/quyết định áp dụng pháp luật; (4) Tổ chức thực hiện quyết định.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Trường hợp nào sau đây BẮT BUỘC phải có hoạt động "áp dụng pháp luật" của cơ quan nhà nước có thẩm quyền?',
      [
        'Khi cần truy cứu trách nhiệm pháp lý đối với người vi phạm pháp luật hoặc khi quyền và nghĩa vụ không tự phát sinh, thay đổi, chấm dứt nếu thiếu quyết định của cơ quan có thẩm quyền.',
        'Khi công dân tự do đi lại trong phạm vi nơi cư trú.',
        'Khi hai bạn sinh viên tự thỏa thuận mượn nhau một cuốn giáo trình.',
        'Khi người dân tự kiềm chế không vượt đèn đỏ.'
      ],
      0,
      'Áp dụng pháp luật được tiến hành khi: xảy ra tranh chấp không tự giải quyết được; cần áp dụng chế tài/trách nhiệm pháp lý; cần quyết định làm phát sinh/thay đổi/chấm dứt QHPL đặc biệt (vd: cấp phép, đăng ký kết hôn); hoặc cần kiểm tra, xác nhận sự kiện pháp lý.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Sự khác nhau cơ bản giữa "văn bản áp dụng pháp luật" và "văn bản quy phạm pháp luật" là gì?',
      [
        'Văn bản áp dụng pháp luật chỉ giải quyết vụ việc cụ thể, áp dụng một lần đối với chủ thể xác định (vd: bản án, quyết định xử phạt); còn VBQPPL chứa quy tắc xử sự chung, áp dụng nhiều lần.',
        'Văn bản áp dụng pháp luật do Quốc hội ban hành, còn VBQPPL do Tòa án ban hành.',
        'Văn bản áp dụng pháp luật không có tính bắt buộc thực hiện.',
        'Hai loại văn bản này hoàn toàn giống nhau về phạm vi hiệu lực.'
      ],
      0,
      'Bản án, quyết định xử phạt hành chính, quyết định bổ nhiệm là văn bản cá biệt (áp dụng 1 lần cho đối tượng cụ thể), khác với VBQPPL (áp dụng lặp lại cho phạm vi rộng).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      '"Áp dụng tương tự quy phạm pháp luật" được dùng trong điều kiện nào?',
      [
        'Khi vụ việc cần giải quyết chưa có quy phạm pháp luật trực tiếp điều chỉnh, nhưng đã có quy phạm điều chỉnh vụ việc khác tương tự và không vi phạm nguyên tắc cấm tương tự (như trong luật hình sự).',
        'Trong mọi vụ án hình sự để mở rộng tội danh mới.',
        'Khi cơ quan áp dụng muốn phạt nặng hơn khung luật đã có.',
        'Khi văn bản quy phạm pháp luật đã có quy định rõ ràng nhưng khó đọc.'
      ],
      0,
      'Trong hình sự (nguyên tắc Nullum crimen sine lege), NGHIÊM CẤM áp dụng tương tự để định tội; tương tự pháp luật chỉ dùng có điều kiện trong dân sự/tư pháp để bảo vệ lẽ công bằng khi có "lỗ hổng pháp luật".',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Phân biệt "áp dụng tương tự quy phạm pháp luật" và "áp dụng tương tự pháp luật":',
      [
        'Tương tự quy phạm dùng một quy phạm cụ thể điều chỉnh quan hệ gần giống; còn tương tự pháp luật dựa vào những nguyên tắc chung và tinh thần của pháp luật khi ngay cả quy phạm tương tự cũng không có.',
        'Hai khái niệm là một, chỉ khác tên gọi.',
        'Tương tự pháp luật ưu tiên áp dụng trước quy phạm trực tiếp.',
        'Tương tự quy phạm chỉ được dùng bởi UBND cấp xã.'
      ],
      0,
      'Thứ tự ưu tiên khi giải quyết vụ việc dân sự thiếu luật: (1) Quy phạm trực tiếp → (2) Tập quán → (3) Tương tự quy phạm pháp luật → (4) Tương tự pháp luật (nguyên tắc chung, lẽ công bằng).',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Biện pháp nào được coi là có ý nghĩa nền tảng, lâu dài nhất để nâng cao ý thức pháp luật và xây dựng văn hóa pháp lý trong xã hội?',
      [
        'Đẩy mạnh tuyên truyền, phổ biến, giáo dục pháp luật gắn với bảo đảm thi hành pháp luật công minh, nghiêm túc, nêu gương của cán bộ, công chức.',
        'Chỉ tăng mức phạt tiền thật cao mà không cần tuyên truyền.',
        'Hạn chế công khai bản án và văn bản luật.',
        'Giao toàn bộ trách nhiệm giáo dục pháp luật cho gia đình.'
      ],
      0,
      'Giáo dục pháp luật chỉ đạt hiệu quả thực chất khi kết hợp đồng bộ với xây dựng luật minh bạch, dễ tiếp cận và thực thi nghiêm minh, "nói đi đôi với làm" từ cơ quan công quyền.',
      'hlu_ch4',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Trong giáo dục pháp luật hiện đại ở Việt Nam (2025–2026), việc ứng dụng Cổng pháp luật quốc gia, VNeID và chuyển đổi số vào phổ biến pháp luật nhằm mục đích cốt lõi gì?',
      [
        'Đưa pháp luật đến gần người dân nhanh chóng, minh bạch, dễ tra cứu, qua đó nâng cao ý thức pháp luật và văn hóa tuân thủ pháp luật trên không gian số.',
        'Thay thế hoàn toàn vai trò của Tòa án nhân dân.',
        'Thu hẹp quyền tiếp cận thông tin pháp luật của công dân.',
        'Loại bỏ hình thức tuyên truyền trực tiếp tại cơ sở.'
      ],
      0,
      'Chuyển đổi số trong phổ biến, giáo dục pháp luật giúp tăng khả năng tiếp cận thông tin chính xác, kịp thời, nâng cao văn hóa pháp lý cộng đồng trong kỷ nguyên số.',
      'hlu_ch4',
      true
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Khi giải thích pháp luật chính thức, văn bản giải thích của cơ quan nào có hiệu lực bắt buộc chung đối với Hiến pháp, luật và pháp lệnh ở Việt Nam?',
      [
        'Ủy ban Thường vụ Quốc hội.',
        'Bộ trưởng Bộ Tư pháp.',
        'Tất cả các trường đại học luật.',
        'Hội luật gia địa phương.'
      ],
      0,
      'Theo Điều 74 Hiến pháp 2013, Ủy ban Thường vụ Quốc hội là cơ quan duy nhất có thẩm quyền giải thích Hiến pháp, luật, pháp lệnh (giải thích chính thức mang tính bắt buộc chung).',
      'hlu_ch4',
      false
    ],

    // ==================== CHƯƠNG 5: VI PHẠM PHÁP LUẬT & TRÁCH NHIỆM PHÁP LÝ (6 câu) ====================
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo Giáo trình ĐH Luật Hà Nội, bốn dấu hiệu cơ bản của một "vi phạm pháp luật" gồm những gì?',
      [
        'Là hành vi xác định của con người; trái pháp luật; có lỗi của chủ thể; do chủ thể có năng lực trách nhiệm pháp lý thực hiện.',
        'Là suy nghĩ xấu trong đầu; gây bức xúc dư luận; có nhân chứng; bị phạt tiền.',
        'Là sự biến thiên nhiên; gây thiệt hại lớn; có bảo hiểm; có đơn tố giác.',
        'Là hành vi đạo đức kém; không được đồng nghiệp ủng hộ; bị nhắc nhở.'
      ],
      0,
      'Phải hội tụ đủ 4 dấu hiệu mới là vi phạm pháp luật. Đặc biệt: chỉ suy nghĩ/ý định chưa biểu hiện ra hành vi thì không bị coi là vi phạm pháp luật.',
      'hlu_ch5',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Bốn yếu tố hợp thành "cấu thành vi phạm pháp luật" gồm những yếu tố nào?',
      [
        'Mặt khách quan, mặt chủ quan, chủ thể và khách thể của vi phạm pháp luật.',
        'Giả định, quy định, chế tài và thời hiệu.',
        'Tâm lý, hệ tư tưởng, văn hóa và đạo đức.',
        'Nguyên đơn, bị đơn, người làm chứng và thẩm phán.'
      ],
      0,
      'Cấu thành VPPL gồm: Mặt khách quan (hành vi, hậu quả, quan hệ nhân quả, thời gian/địa điểm...), Mặt chủ quan (lỗi, động cơ, mục đích), Chủ thể (cá nhân/tổ chức đủ năng lực TNPL) và Khách thể (quan hệ xã hội được pháp luật bảo vệ bị xâm hại).',
      'hlu_ch5',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Trong mặt chủ quan của vi phạm pháp luật, yếu tố nào là bắt buộc phải có đối với mọi vi phạm pháp luật?',
      [
        'Lỗi (cố ý trực tiếp, cố ý gián tiếp, vô ý do quá tự tin hoặc vô ý do cẩu thả).',
        'Động cơ vụ lợi.',
        'Mục đích chính trị.',
        'Tình tiết giảm nhẹ.'
      ],
      0,
      'Lỗi là trạng thái tâm lý phản ánh thái độ của chủ thể đối với hành vi trái pháp luật và hậu quả của nó. Không có lỗi thì không cấu thành vi phạm pháp luật.',
      'hlu_ch5',
      false
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Tình huống: Ông K lái xe đúng luật trên đường thì bất ngờ bị một cơn động kinh chưa từng có tiền sử khiến xe lao lên lề làm gãy hàng rào công cộng. Xét theo lý luận VPPL, hành vi này có phải vi phạm pháp luật không?',
      [
        'Không phải vi phạm pháp luật vì thiếu yếu tố lỗi và khả năng điều khiển hành vi tại thời điểm sự việc (sự kiện bất ngờ/bất khả kháng).',
        'Là tội phạm hình sự nghiêm trọng.',
        'Luôn bị xử phạt hành chính vì có thiệt hại vật chất.',
        'Là vi phạm kỷ luật nhà nước.'
      ],
      0,
      'Thiếu yếu tố lỗi (do mất khả năng điều khiển bất ngờ ngoài ý chí) thì không cấu thành vi phạm pháp luật; tuy nhiên vấn đề bồi thường dân sự thực hiện theo quy định riêng của BLDS về nguồn nguy hiểm cao độ/sự kiện bất khả kháng.',
      'hlu_ch5',
      false
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Phân loại theo ngành luật và mức độ nguy hiểm, có 4 loại "trách nhiệm pháp lý" cơ bản nào?',
      [
        'Trách nhiệm hình sự, trách nhiệm hành chính, trách nhiệm dân sự và trách nhiệm kỷ luật.',
        'Trách nhiệm gia đình, tôn giáo, tập quán và dư luận.',
        'Trách nhiệm chính trị, quân sự, thương mại và ngoại giao.',
        'Trách nhiệm tự phê bình, nhắc nhở, kiểm điểm và phê bình.'
      ],
      0,
      'Bốn loại trách nhiệm pháp lý truyền thống tương ứng 4 nhóm vi phạm pháp luật: hình sự (tội phạm), hành chính (VPHC), dân sự (vi phạm dân sự) và kỷ luật (vi phạm nội quy, kỷ luật công vụ/lao động).',
      'hlu_ch5',
      false
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Nhận định nào sau đây ĐÚNG về nguyên tắc truy cứu trách nhiệm pháp lý?',
      [
        'Một hành vi vi phạm pháp luật có thể đồng thời chịu trách nhiệm hình sự hoặc hành chính KÈM trách nhiệm dân sự (bồi thường thiệt hại), nhưng không bị truy cứu 2 lần cùng một loại trách nhiệm (không vừa bị phạt hình sự vừa bị phạt hành chính cho cùng hành vi).',
        'Người vi phạm luôn phải chịu cùng lúc cả 4 loại trách nhiệm pháp lý.',
        'Chỉ truy cứu trách nhiệm hình sự sau khi người vi phạm đã hoàn tất thời hiệu 50 năm.',
        'Bồi thường dân sự sẽ xóa bỏ hoàn toàn tội phạm hình sự đặc biệt nghiêm trọng.'
      ],
      0,
      'Nguyên tắc "một hành vi chỉ bị xử lý một lần" (non bis in idem) đối với chế tài công (hình sự/hành chính); nhưng vẫn có thể kết hợp với trách nhiệm dân sự (bồi thường) và trách nhiệm kỷ luật tùy trường hợp.',
      'hlu_ch5',
      false
    ]
  ];

  window.CA4_HLU_5CH_EXTRA = rows.map(function (r) {
    return {
      topic: r[0],
      level: r[1],
      prompt: r[2],
      options: r[3],
      answer: r[4],
      explanation: r[5],
      hluChapter: r[6],
      is2025Update: Boolean(r[7])
    };
  });
})();
