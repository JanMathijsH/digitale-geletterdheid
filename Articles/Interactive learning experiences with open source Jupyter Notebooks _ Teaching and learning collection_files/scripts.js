jQuery(document).ready(function ($) {
    $('a[data-toggle="tab"]').on('click', function (e) {
        e.preventDefault();
        var target = $(this).attr('href');

        $(this).closest('ul').find('li').removeClass('active');
        $(this).closest('li').addClass('active');

        $(target).closest('.tab-content').find('.tab-pane').removeClass('active in');
        $(target).addClass('active in');
    });

     // Accordion for .panel-group
     $('.panel-group').on('click', '.panel-heading', function (e) {
        e.preventDefault();
        var $panel = $(this).closest('.panel');
        var $collapse = $panel.find('.panel-collapse');
        var $group = $(this).closest('.panel-group');

        // close other open panels
        $group.find('.panel-collapse').not($collapse).slideUp().removeClass('in');
        $group.find('.panel-heading').not(this).removeClass('active');

        // toggle clicked panel
        $collapse.slideToggle().toggleClass('in');
        $(this).toggleClass('active');
     });

     // Toggle collapse for .advanced_search
     $(document).on('click', '.advanced_search', function (e) {
        e.preventDefault();
        var $trigger = $(this);
        var targetSelector = $trigger.attr('data-target') || $trigger.attr('href') || '';
        var $collapse = $();

        // Support bootstrap-like targets (#id) when available.
        if (targetSelector && targetSelector.indexOf('#') !== -1) {
            targetSelector = '#' + targetSelector.split('#').pop();
            $collapse = $(targetSelector);
        }

        if (!$collapse.length) {
            $collapse = $trigger.nextAll('.collapse').first();
        }
        if (!$collapse.length) {
            $collapse = $trigger.closest('.widget').find('.collapse').first();
        }
        if (!$collapse.length) {
            $collapse = $trigger.closest('.archive-intro').find('.collapse').first();
        }
        if ($collapse.length) {
            $collapse.stop(true, true).slideToggle().toggleClass('active');
            $trigger.toggleClass('collapsed');
        }
     });
});