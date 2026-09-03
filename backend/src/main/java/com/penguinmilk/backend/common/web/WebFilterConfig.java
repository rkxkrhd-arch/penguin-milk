package com.penguinmilk.backend.common.web;

import com.penguinmilk.backend.common.observability.RequestLogFilter;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerExceptionResolver;

/**
 * 필터 순서(R-06·R-12): RequestId → RequestLog → FilterExceptionBridge → (Security -100) → MVC.
 * Bridge가 Security 계층 예외까지 받아 전역 핸들러로 위임한다.
 */
@Configuration
public class WebFilterConfig {

    @Bean
    public FilterRegistrationBean<RequestIdFilter> requestIdFilter() {
        var bean = new FilterRegistrationBean<>(new RequestIdFilter());
        bean.setOrder(-110);
        return bean;
    }

    @Bean
    public FilterRegistrationBean<RequestLogFilter> requestLogFilter() {
        var bean = new FilterRegistrationBean<>(new RequestLogFilter());
        bean.setOrder(-109);
        return bean;
    }

    @Bean
    public FilterRegistrationBean<FilterExceptionBridge> filterExceptionBridge(
            @Qualifier("handlerExceptionResolver") HandlerExceptionResolver resolver) {
        var bean = new FilterRegistrationBean<>(new FilterExceptionBridge(resolver));
        bean.setOrder(-105);
        return bean;
    }
}
